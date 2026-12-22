import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { z } from "zod";

const mockStore = {
  nodes: new Map<string, Record<string, unknown>>(),
  edges: new Map<string, Record<string, unknown>>(),
  endpoints: new Map<string, Record<string, unknown>>(),
  events: new Map<string, Record<string, unknown>>(),
  identityProviders: new Map<string, Record<string, unknown>>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) {}
    async query(ref: unknown) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === "canvas:getBackendElements") {
        return {
          nodes: Array.from(mockStore.nodes.values()),
          edges: Array.from(mockStore.edges.values()),
          endpoints: Array.from(mockStore.endpoints.values()),
          events: Array.from(mockStore.events.values()),
          identityProviders: Array.from(mockStore.identityProviders.values()),
          testCases: [],
        };
      }
      throw new Error(`Unexpected query in mock: ${name}`);
    }
    async mutation(ref: unknown, args: Record<string, unknown>) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      switch (name) {
        case "canvas:upsertBackendNode": {
          mockStore.nodes.set(String(args.nodeId), {
            nodeId: args.nodeId,
            type: args.type,
            position: args.position,
            data: args.data,
          });
          return null;
        }
        case "canvas:patchNodeData": {
          const existing = mockStore.nodes.get(String(args.nodeId));
          if (existing) {
            existing.data = {
              ...((existing.data as Record<string, unknown>) || {}),
              ...((args.patch as Record<string, unknown>) || {}),
            };
          }
          return null;
        }
        case "canvas:removeBackendNode": {
          mockStore.nodes.delete(String(args.nodeId));
          return null;
        }
        case "canvas:upsertBackendEdge": {
          mockStore.edges.set(String(args.edgeId), {
            edgeId: args.edgeId,
            source: args.source,
            target: args.target,
            type: args.type,
            sourceHandle: args.sourceHandle,
            targetHandle: args.targetHandle,
            data: args.data,
          });
          return null;
        }
        case "canvas:removeBackendEdge": {
          mockStore.edges.delete(String(args.edgeId));
          return null;
        }
        default:
          return null;
      }
    }
  }
  return { ConvexHttpClient: MockConvexHttpClient };
});

import {
  addWebPageActionTool,
  configureWebPageRealtimeAndCleanupTool,
  getActionBodyGenerator,
  upsertWebPageSectionTool,
} from "../tools";
import { auditCanvasInvariants } from "../agent/nodes/audit";
import {
  WEBPAGE_SUBAGENT_CONFIGS,
  getWebPageSubagentPromptAndTools,
  planWebPageSubagents,
  runWebPageCoordinatorStep,
} from "../agent/nodes/webPageSubagents";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../state";
import type { SupportedChatModel } from "../llmFactory";

const toolCfg = {
  configurable: {
    state: {
      projectId: "proj-wp-subagents",
      convexUrl: "https://mock.convex.cloud",
      messages: [new HumanMessage("Build a chat app with /auth/login and /chat")],
    },
  },
};

function makeBaseState(
  overrides: Partial<typeof GraphAnnotation.State> = {},
): typeof GraphAnnotation.State {
  return {
    messages: [],
    projectId: "proj-wp-subagents",
    convexUrl: "https://mock.convex.cloud",
    token: "",
    viewportCenter: { x: 0, y: 0 },
    intent: "EDIT_SYSTEM",
    canvasStateContext: "",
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

describe("WebPage subagents and auth-page isolation", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
    mockStore.endpoints.clear();
    mockStore.events.clear();
    mockStore.identityProviders.clear();
  });

  it("routes WebPage instructions to focused subagent subsets instead of overloading one monolithic prompt", () => {
    expect(
      planWebPageSubagents({
        instruction: "Create public web pages /auth/login and /auth/register",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **Web App** [id: `webapp-1`, type: `webApp`]",
      }),
    ).toEqual(["routeAndAccess"]);

    expect(
      planWebPageSubagents({
        instruction: "Add unmount cleanup to reset useChatStore and subscribe to WebSocket message listener",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(["realtimeAndCleanup"]);

    expect(
      planWebPageSubagents({
        instruction: "Update responsive grid layout and themeTokens in Studio",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(["studioDesign"]);

    expect(
      planWebPageSubagents({
        instruction: "Add sendMessage button and messages state to /chat section",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(["sectionsAndActions"]);

    const { tools } = getWebPageSubagentPromptAndTools(["realtimeAndCleanup"]);
    expect(tools.map((t) => t.name)).toEqual([
      "inspect_canvas_graph",
      "configure_web_page_realtime_and_cleanup",
      "upsert_web_page",
      "add_web_page_action",
    ]);
    expect(WEBPAGE_SUBAGENT_CONFIGS.routeAndAccess.tools.length).toBeLessThanOrEqual(5);
    expect(WEBPAGE_SUBAGENT_CONFIGS.studioDesign.tools.length).toBeLessThanOrEqual(6);
  });

  it("blocks adding chat/messages/inputText/sendMessage onto /auth/login and flags it in auditCanvasInvariants", async () => {
    mockStore.nodes.set("page-login", {
      nodeId: "page-login",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "/auth/login",
        route: "/auth/login",
        accessType: "public",
        sections: [{ id: "sec-main", name: "Main Content", actions: [], stateObjects: [] }],
      },
    });
    mockStore.nodes.set("page-chat", {
      nodeId: "page-chat",
      type: "webPage",
      position: { x: 0, y: 200 },
      data: {
        label: "/chat",
        route: "/chat",
        accessType: "private",
        sections: [{ id: "sec-chat", name: "Main Content", actions: [], stateObjects: [] }],
      },
    });

    const secRes = JSON.parse(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: "page-login",
          name: "Main Content",
          stateObjects: [{ name: "messages", type: "ChatMessage[]", isArray: true }],
          localHooks: [{ name: "inputText", hookType: "useState", valueType: "string" }],
          actions: [
            {
              name: "sendMessage",
              event: "click",
              actionSteps: [{ type: "notification", notifyMessage: "sent" }],
            },
          ],
          componentBindings: [{ component: "chat", label: "Chat" }],
        },
        toolCfg,
      ),
    );
    expect(secRes.ok).toBe(false);
    expect(secRes.error).toBe("auth_page_domain_pollution");

    const actRes = JSON.parse(
      await addWebPageActionTool.invoke(
        {
          webPageNodeId: "page-login",
          actionName: "sendMessage",
          event: "click",
          buttonLabel: "Send Message",
        },
        toolCfg,
      ),
    );
    expect(actRes.ok).toBe(false);
    expect(actRes.error).toBe("auth_page_domain_pollution");

    // Legitimate chat section on /chat succeeds
    const chatRes = JSON.parse(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: "page-chat",
          name: "Main Content",
          stateObjects: [{ name: "messages", type: "ChatMessage[]", isArray: true }],
          localHooks: [{ name: "inputText", hookType: "useState", valueType: "string" }],
          actions: [
            {
              name: "sendMessage",
              event: "click",
              actionSteps: [{ type: "notification", notifyMessage: "sent" }],
            },
          ],
        },
        toolCfg,
      ),
    );
    expect(chatRes.ok).toBe(true);

    // Audit also catches polluted auth pages if already present in snapshot
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "page-login",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "/auth/login",
            route: "/auth/login",
            sections: [
              {
                id: "sec-main",
                name: "Main Content",
                stateObjects: [{ id: "st-1", name: "messages", type: "array" }],
                localHooks: [{ id: "hk-1", name: "inputText", hookType: "useState" }],
                actions: [{ id: "act-1", name: "sendMessage", event: "click", actionSteps: [] }],
              },
            ],
          },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(warnings.some((w) => w.includes("auth_page_domain_pollution") || w.includes("Blocked adding non-auth"))).toBe(true);
  });

  it("does not silently fall back to /auth/login in frontendGenerators when targeting /chat", async () => {
    const capturedPrompts: string[] = [];
    const stubGenLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("{}"),
      bindTools: () => ({
        invoke: async (msgs: Array<{ content?: unknown }>) => {
          capturedPrompts.push(msgs.map((m) => String(m?.content ?? "")).join("\n"));
          return new AIMessage({
            content: "",
            tool_calls: [
              {
                id: "gen_1",
                name: "build_upsert_web_page_section_fields",
                args: {
                  name: "Chat Feed",
                  stateObjects: [{ name: "messages", type: "ChatMessage[]", isArray: true }],
                  actions: [{ name: "sendMessage", event: "submit", actionSteps: [] }],
                },
              },
            ],
          });
        },
      }),
    });

    const gen = getActionBodyGenerator("upsert_web_page_section")!;
    const expanded = await gen.generateFromRaw(
      {
        intent: "Add messages list and sendMessage action to /chat",
      },
      {
        toolName: "upsert_web_page_section",
        state: makeBaseState({
          messages: [new HumanMessage("Build a chat app with login and send message")],
        }),
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes: [
          {
            id: "page-login",
            type: "webPage",
            data: { label: "/auth/login", route: "/auth/login", sections: [{ id: "sec-l", name: "Main Content" }] },
          },
          {
            id: "page-chat",
            type: "webPage",
            data: { label: "/chat", route: "/chat", sections: [{ id: "sec-c", name: "Main Content" }] },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        llm: stubGenLlm,
      },
    );

    const parsed = z.object({ webPageNodeId: z.string() }).parse(expanded);
    expect(parsed.webPageNodeId).toBe("page-chat");
    expect(capturedPrompts[0]).toContain("Other WebPages on canvas");
  });

  it("executes configure_web_page_realtime_and_cleanup to wire WebSocket listeners and configure unmountCleanup", async () => {
    mockStore.nodes.set("ws-1", {
      nodeId: "ws-1",
      type: "websocket",
      position: { x: 200, y: 0 },
      data: {
        label: "Chat Socket",
        clientListeners: [{ id: "cl-msg", name: "message.received" }],
      },
    });
    mockStore.nodes.set("store-chat", {
      nodeId: "store-chat",
      type: "state_store",
      position: { x: -200, y: 0 },
      data: {
        label: "useChatStore",
        storeName: "useChatStore",
        fields: [{ id: "f-msg", name: "messages", type: "ChatMessage[]" }],
      },
    });
    mockStore.nodes.set("page-chat", {
      nodeId: "page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: { label: "/chat", route: "/chat", sections: [] },
    });

    const res = JSON.parse(
      await configureWebPageRealtimeAndCleanupTool.invoke(
        {
          webPageNodeId: "/chat",
          websocketListeners: [{ eventName: "message.received" }],
          realtimeConnections: [{ protocol: "SSE", eventName: "token.stream" }],
          unmountCleanup: {
            enabled: true,
            resetStoreNames: ["useChatStore"],
            resetFields: [{ storeName: "useChatStore", fieldName: "messages" }],
            keepalive: true,
          },
        },
        toolCfg,
      ),
    );

    expect(res.ok).toBe(true);
    expect(res.websocketEnabled).toBe(true);
    expect(res.websocketListeners).toHaveLength(1);
    expect(res.realtimeConnections).toHaveLength(1);
    expect(res.unmountCleanup.resetStoreIds).toEqual(["store-chat"]);
    expect(res.unmountCleanup.resetFields[0]?.fieldId).toBe("f-msg");
    expect(mockStore.edges.size).toBe(1);
  });

  it("coordinates queued WebPage subagents sequentially across tool calls", async () => {
    let callCount = 0;
    const subagentLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("done"),
      bindTools: (toolsArg: unknown) => ({
        invoke: async () => {
          callCount += 1;
          const toolNames = Array.isArray(toolsArg)
            ? toolsArg.map((t) => (t as { name?: string }).name)
            : [];
          if (callCount === 1) {
            expect(toolNames).toContain("upsert_web_page");
            expect(toolNames).not.toContain("upsert_web_page_section");
            return new AIMessage({
              content: "",
              tool_calls: [{ id: "tc-1", name: "upsert_web_page", args: { label: "/chat", route: "/chat" } }],
            });
          }
          if (callCount === 2) {
            return new AIMessage("Created /chat page (page-chat).");
          }
          expect(toolNames).toContain("upsert_web_page_section");
          expect(toolNames).not.toContain("upsert_web_page");
          return new AIMessage("Added section and sendMessage action on /chat.");
        },
      }),
    });

    const step1 = await runWebPageCoordinatorStep({
      state: makeBaseState({
        activeSpecialistTask: {
          specialist: "webPage",
          instruction: "Create /chat page route and add messages section with sendMessage button",
        },
      }),
      config: {},
      builderLlm: subagentLlm,
      loadFreshCanvasContext: async () => ({
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **WebApp** [id: `webapp-1`, type: `webApp`]",
      }),
    });

    expect(step1.activeSpecialistTask?.activeWebPageSubagent).toBe("routeAndAccess");
    expect(step1.activeSpecialistTask?.webPageSubagentQueue).toEqual(["sectionsAndActions"]);

    const step2 = await runWebPageCoordinatorStep({
      state: makeBaseState({
        ...step1,
        messages: [
          ...(step1.messages ?? []),
          new ToolMessage({ name: "upsert_web_page", tool_call_id: "tc-1", content: "{\"ok\":true}" }),
        ],
      }),
      config: {},
      builderLlm: subagentLlm,
      loadFreshCanvasContext: async () => ({
        liveCanvas: "### EXISTING CANVAS NODES (2)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    });

    expect(step2.activeSpecialistTask).toBeNull();
    expect(step2.completedSpecialistSteps?.[0]?.specialist).toBe("webPage");
  });
});
