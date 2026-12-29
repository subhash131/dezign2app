import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { AIMessage, AIMessageChunk, HumanMessage, ToolMessage, type BaseMessage } from "@langchain/core/messages";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda, type Runnable } from "@langchain/core/runnables";
import { z } from "zod";

const { capturedCustomEvents } = vi.hoisted(() => ({
  capturedCustomEvents: [] as Array<{ name: string; data: Record<string, unknown> }>,
}));

vi.mock("@langchain/core/callbacks/dispatch", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@langchain/core/callbacks/dispatch")>();
  return {
    ...actual,
    dispatchCustomEvent: async (
      name: string,
      data: unknown,
      config?: unknown,
    ) => {
      if (data && typeof data === "object") {
        capturedCustomEvents.push({
          name,
          data: data as Record<string, unknown>,
        });
      }
      return actual.dispatchCustomEvent(
        name,
        data,
        config as Parameters<typeof actual.dispatchCustomEvent>[2],
      );
    },
  };
});

const mockStore = {
  nodes: new Map<string, Record<string, unknown>>(),
  edges: new Map<string, Record<string, unknown>>(),
  endpoints: new Map<string, Record<string, unknown>>(),
  events: new Map<string, Record<string, unknown>>(),
  identityProviders: new Map<string, Record<string, unknown>>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) { }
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
  getWebPageActionsTool,
  getWebPageHooksTool,
  patchNodeDataTool,
  removeWebPageHookTool,
  upsertWebPageActionTool,
  upsertWebPageComponentTool,
  upsertWebPageHookTool,
  upsertWebPageSectionTool,
  upsertWebPageStateTool,
} from "../tools";
import { auditCanvasInvariants, filterAuditWarningsForDirectEdit } from "../agent/nodes/audit";
import {
  WEBPAGE_SUBAGENT_CONFIGS,
  getWebPageSubagentPromptAndTools,
  planWebPageSubagents,
  runWebPageCoordinatorStep,
} from "../agent/nodes/webPageSubagents";
import { createCanvasBuilderNodes } from "../agent/nodes/canvasBuilders";
import { afterTools, shouldContinue, shouldContinueSpecialist } from "../agent/router";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../state";
import type { SupportedChatModel } from "../llmFactory";
import { formatCanvasState, type FetchedCanvasElements } from "../utils";

function createWebPageMockLlm(opts: {
  onStructured?: (input: BaseLanguageModelInput) => Record<string, unknown> | Promise<Record<string, unknown>>;
  onToolsInvoke?: (input: BaseLanguageModelInput) => AIMessageChunk | Promise<AIMessageChunk>;
  onBindTools?: (tools: BindToolsInput[]) => void;
}): SupportedChatModel {
  class MockWebPageChatModel extends BaseChatModel {
    constructor() {
      super({});
    }
    _llmType(): string {
      return "mock-webpage-subagent";
    }
    async _generate(
      messages: BaseMessage[],
      _options: this["ParsedCallOptions"],
      _runManager?: CallbackManagerForLLMRun,
    ): Promise<ChatResult> {
      const msg = opts.onToolsInvoke
        ? await opts.onToolsInvoke(messages)
        : new AIMessageChunk("");
      return { generations: [{ text: String(msg.content ?? ""), message: msg }] };
    }
    bindTools(
      tools: BindToolsInput[],
    ): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
      opts.onBindTools?.(tools);
      const first = tools[0];
      if (
        tools.length === 1 &&
        first &&
        typeof first === "object" &&
        "function" in first &&
        first.function &&
        typeof first.function === "object" &&
        "name" in first.function
      ) {
        const fnName = String(first.function.name || "extract");
        return RunnableLambda.from(async (input: BaseLanguageModelInput) => {
          const parsed = opts.onStructured ? await opts.onStructured(input) : {};
          return new AIMessageChunk({
            content: JSON.stringify(parsed),
            tool_calls: [{ id: "tc_struct", name: fnName, args: parsed }],
          });
        });
      }
      return RunnableLambda.from(async (input: BaseLanguageModelInput) => {
        if (opts.onToolsInvoke) {
          return opts.onToolsInvoke(input);
        }
        return new AIMessageChunk("");
      });
    }
  }
  return new MockWebPageChatModel();
}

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
    ).toEqual(expect.arrayContaining(["wsListeners", "unmountCleanup"]));

    expect(
      planWebPageSubagents({
        instruction: "Update responsive grid layout and themeTokens in Studio",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(["studioDesign"]);

    expect(
      planWebPageSubagents({
        instruction: "Add sendMessage button and onChange action to /chat section",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(expect.arrayContaining(["actionsAndEvents", "sectionComponents"]));

    expect(
      planWebPageSubagents({
        instruction: "Configure visibilityRule and propMappings on EmailInput component",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page-login`, type: `webPage`]",
      }),
    ).toEqual(["sectionComponents"]);

    expect(
      planWebPageSubagents({
        instruction: "Update section libraries, dynamic-no-ssr loadStrategy, and uiPrompt",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(["sectionShell"]);

    expect(
      planWebPageSubagents({
        instruction: "Update stateObject defaultValue and renderConfig",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(["sectionState"]);

    expect(
      planWebPageSubagents({
        instruction: "Add WebRTC listener subscription on /call",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/call** [id: `page-call`, type: `webPage`]",
      }),
    ).toEqual(["rtcListeners"]);

    expect(
      planWebPageSubagents({
        instruction: "Configure SSE realtimeConnection and subscriptionBindings",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/chat** [id: `page-chat`, type: `webPage`]",
      }),
    ).toEqual(["realtimeConnections"]);

    const { tools } = getWebPageSubagentPromptAndTools(["wsListeners"]);
    expect(tools.map((t) => t.name)).toEqual([
      "inspect_canvas_graph",
      "get_webpage_realtime",
      "configure_web_page_realtime_and_cleanup",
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
          expect(toolNames).toContain("upsert_web_page_component");
          expect(toolNames).not.toContain("upsert_web_page");
          return new AIMessage("Added section component and button on /chat.");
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
    expect(step1.activeSpecialistTask?.webPageSubagentQueue).toEqual(["sectionComponents"]);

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

  it("plans stateAndTypes and hooks subagents and routes directCanvasEdit to verifyAgent when webPageAgent finishes", () => {
    expect(
      planWebPageSubagents({
        instruction: "Create OrderItem DTO type, useOrderStore Zustand store, and shared useOrderTotal custom hook for /orders",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/orders** [id: `page-orders`, type: `webPage`]",
      }),
    ).toEqual(expect.arrayContaining(["stateAndTypes", "pageLocalHooks"]));

    expect(
      shouldContinueSpecialist(
        makeBaseState({
          directCanvasEdit: true,
          messages: [new AIMessage("Done")],
        }),
      ),
    ).toBe("verifyAgent");
  });

  it("acts as WebPage Architect + Verifier, catching missing TypesNode/actionSteps via programmatic audit and dispatching repair", async () => {
    const architectCalls: string[] = [];
    let architectTurn = 0;

    const architectLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        const promptText = msgs.map((m) => String(m?.content ?? "")).join("\n");
        architectCalls.push(promptText);
        architectTurn += 1;

        if (promptText.includes("WebPage Implementation Verifier")) {
          const hasFixedAudit = !promptText.includes("without a matching TypesNode definition");
          return new AIMessage(
            JSON.stringify({
              passed: hasFixedAudit,
              missingItems: hasFixedAudit ? [] : ["Missing TaskItem type on TypesNode"],
              summary: hasFixedAudit
                ? "Verified types, state store, actionSteps, and Studio bindings."
                : "Missing TaskItem type mapping.",
            }),
          );
        }

        if (architectTurn === 1) {
          return new AIMessage(
            JSON.stringify({
              planSummary: "1. stateAndTypes: TaskItem + useTaskStore -> 2. sectionsAndActions: /tasks actions",
              action: "dispatch",
              subagent: "stateAndTypes",
              instruction: "Create TaskItem interface on TypesNode and tasks state on useTaskStore",
            }),
          );
        }

        if (architectTurn === 2) {
          return new AIMessage(
            JSON.stringify({
              planSummary: "1. stateAndTypes done -> 2. verify",
              action: "verify",
              rationale: "Check programmatic audit and requirement completeness.",
            }),
          );
        }

        if (promptText.includes("VERIFICATION FEEDBACK TO FIX NOW") || promptText.includes("PROGRAMMATIC AUDIT FINDINGS")) {
          return new AIMessage(
            JSON.stringify({
              planSummary: "Repair missing TaskItem type on TypesNode",
              action: "dispatch",
              subagent: "stateAndTypes",
              instruction: "Add TaskItem interface via upsert_types_node",
            }),
          );
        }

        return new AIMessage(
          JSON.stringify({
            planSummary: "All linked items complete",
            action: "verify",
            rationale: "Re-verify after repair.",
          }),
        );
      },
    });

    let builderTurn = 0;
    const builderLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("done"),
      bindTools: (toolsArg: unknown) => ({
        invoke: async () => {
          builderTurn += 1;
          const toolNames = Array.isArray(toolsArg)
            ? toolsArg.map((t) => (t as { name?: string }).name)
            : [];
          expect(toolNames).toContain("upsert_types_node");
          expect(toolNames).toContain("upsert_state_store");

          if (builderTurn === 1) {
            return new AIMessage({
              content: "",
              tool_calls: [{ id: "tc-store", name: "upsert_state_store", args: { storeName: "useTaskStore" } }],
            });
          }
          if (builderTurn === 2) {
            return new AIMessage("Created useTaskStore.");
          }
          if (builderTurn === 3) {
            return new AIMessage({
              content: "",
              tool_calls: [{ id: "tc-types", name: "upsert_types_node", args: { types: [{ name: "TaskItem", kind: "interface" }] } }],
            });
          }
          return new AIMessage("Added TaskItem interface on TypesNode.");
        },
      }),
    });

    const brokenSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          nodeId: "page-tasks",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "/tasks",
            route: "/tasks",
            sections: [
              {
                id: "sec-1",
                name: "Tasks",
                stateObjects: [{ id: "st-1", name: "tasks", type: "TaskItem[]", isArray: true }],
                actions: [
                  {
                    id: "act-1",
                    name: "loadTasks",
                    event: "onMount",
                    actionSteps: [{ id: "step-1", order: 1, type: "api_call", endpointId: "ep-tasks" }],
                  },
                ],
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
    };

    const fixedSnapshot: FetchedCanvasElements = {
      ...brokenSnapshot,
      rawNodes: [
        ...brokenSnapshot.rawNodes,
        {
          nodeId: "types-global",
          type: "types",
          position: { x: -200, y: 0 },
          data: {
            label: "Types",
            types: [{ id: "type-task", name: "TaskItem", kind: "interface", fields: [] }],
          },
        },
      ],
    };

    // Step 1: WebPage Architect dispatches stateAndTypes
    const step1 = await runWebPageCoordinatorStep({
      state: makeBaseState({
        activeSpecialistTask: {
          specialist: "webPage",
          instruction: "Configure tasks state and TaskItem type for /tasks",
        },
      }),
      config: {},
      builderLlm,
      architectLlm,
      loadFreshCanvasContext: async () => ({
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/tasks** [id: `page-tasks`, type: `webPage`]",
        snapshot: brokenSnapshot,
      }),
    });

    expect(step1.activeSpecialistTask?.activeWebPageSubagent).toBe("stateAndTypes");
    expect(step1.activeSpecialistTask?.webPageArchitectPlan).toContain("TaskItem");

    // Step 2: stateAndTypes finishes -> Architect calls Verifier -> Verifier catches missing TaskItem -> Architect dispatches repair
    const step2 = await runWebPageCoordinatorStep({
      state: makeBaseState({
        ...step1,
        messages: [
          ...(step1.messages ?? []),
          new ToolMessage({ name: "upsert_state_store", tool_call_id: "tc-store", content: "{\"ok\":true}" }),
        ],
      }),
      config: {},
      builderLlm,
      architectLlm,
      loadFreshCanvasContext: async () => ({
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/tasks** [id: `page-tasks`, type: `webPage`]",
        snapshot: brokenSnapshot,
      }),
    });

    expect(step2.activeSpecialistTask?.activeWebPageSubagent).toBe("stateAndTypes");
    expect(step2.activeSpecialistTask?.webPageVerifyRetries).toBe(1);

    // Step 3: Repair finishes -> Architect calls Verifier -> passes!
    const step3 = await runWebPageCoordinatorStep({
      state: makeBaseState({
        ...step2,
        messages: [
          ...(step2.messages ?? []),
          new ToolMessage({ name: "upsert_types_node", tool_call_id: "tc-types", content: "{\"ok\":true}" }),
        ],
      }),
      config: {},
      builderLlm,
      architectLlm,
      loadFreshCanvasContext: async () => ({
        liveCanvas: "### EXISTING CANVAS NODES (2)\n- **/tasks** [id: `page-tasks`, type: `webPage`]\n- **Types** [id: `types-global`, type: `types`]",
        snapshot: fixedSnapshot,
      }),
    });

    expect(step3.activeSpecialistTask).toBeNull();
    expect(step3.completedSpecialistSteps?.[0]?.specialist).toBe("webPage");
    expect(architectCalls.some((c) => c.includes("WebPage Implementation Verifier"))).toBe(true);
  });

  it("formatCanvasState recognizes WebApp-to-WebPage connections when Convex nodes use nodeId instead of id", () => {
    const formatted = formatCanvasState({
      nodes: [
        {
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WhatsApp WebApp",
            zones: [{ id: "public", name: "Public", handleId: "public-in", accessType: "public" }],
          },
        },
        {
          nodeId: "page-login",
          type: "webPage",
          position: { x: 300, y: 0 },
          data: { label: "/login", route: "/login", accessType: "public", zoneId: "public", sections: [] },
        },
      ],
      edges: [
        {
          edgeId: "edge-1",
          source: "webapp-1",
          target: "page-login",
          sourceHandle: "public-in",
          targetHandle: "page-in",
          type: "connection",
        },
      ],
      endpoints: [],
      events: [],
      testCases: [],
    });

    expect(formatted).toContain("connectedWebAppId=webapp-1");
    expect(formatted).not.toContain("DISCONNECTED");
  });

  it("flags auth pages with section UI/hooks/state that are missing a declarative type='auth' action", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WebApp",
            authNodeId: "auth-1",
            zones: [{ id: "public", name: "Public", handleId: "public-in", accessType: "public" as const }],
          },
        },
        {
          nodeId: "auth-1",
          type: "auth",
          position: { x: -200, y: 0 },
          data: { label: "BetterAuth" },
        },
        {
          nodeId: "page-login",
          type: "webPage",
          position: { x: 250, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            accessType: "public" as const,
            zoneId: "public",
            sections: [
              {
                id: "sec-main",
                name: "Main Content",
                localHooks: [{ id: "hk-email", name: "email", hookType: "useState" as const }],
                actions: [],
                componentBindings: [
                  { id: "cb-btn", name: "Sign In", componentType: "button" as const },
                ],
              },
            ],
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "e-auth",
          source: "auth-1",
          target: "webapp-1",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
          type: "connection",
        },
        {
          edgeId: "e-login",
          source: "webapp-1",
          target: "page-login",
          sourceHandle: "public-in",
          targetHandle: "page-in",
          type: "connection",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(
      warnings.some((w) => w.includes('Auth WebPage "/login"') && w.includes('type: "auth"')),
    ).toBe(true);
  });

  it("instructs WebPage subagents when to use section.localHooks vs StateStoreNode", () => {
    expect(WEBPAGE_SUBAGENT_CONFIGS.pageLocalHooks.systemPrompt).toContain("section.localHooks[]");
    expect(WEBPAGE_SUBAGENT_CONFIGS.actionsAndEvents.systemPrompt).toContain("hook_call");
    expect(WEBPAGE_SUBAGENT_CONFIGS.stateAndTypes.systemPrompt).toContain("useLoginStore");
    expect(WEBPAGE_SUBAGENT_CONFIGS.stateAndTypes.systemPrompt).toContain("pageLocalHooks");
    expect(WEBPAGE_SUBAGENT_CONFIGS.sectionState.systemPrompt).toContain("section.stateObjects[]");
    expect(WEBPAGE_SUBAGENT_CONFIGS.sectionComponents.systemPrompt).toContain("localHooks[]");
  });

  it("preserves event='change' and hook_call steps in add_web_page_action and dedicated per-config tools", async () => {
    mockStore.nodes.set("page-signup", {
      nodeId: "page-signup",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "/signup",
        route: "/signup",
        accessType: "public",
        isAuthPage: true,
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            localHooks: [
              { id: "hook-email", name: "email", hookType: "useState", setterName: "setEmail", valueType: "string" },
            ],
            actions: [],
            stateObjects: [],
            componentBindings: [],
          },
        ],
      },
    });

    const addGen = getActionBodyGenerator("add_web_page_action")!;
    const expanded = (await addGen.generateFromRaw(
      {
        webPageNodeId: "page-signup",
        sectionId: "sec-main",
        actionName: "onChangeEmail",
        event: "change",
        hookName: "email",
        hookCallMode: "setter",
        hookSetterName: "setEmail",
        route: "/api/auth/updateEmail",
      },
      {
        toolName: "add_web_page_action",
        state: makeBaseState(),
        snapshot: { rawNodes: [], rawEdges: [], endpoints: [], events: [], identityProviders: [], testCases: [] },
        nodes: Array.from(mockStore.nodes.values()).map((n) => ({
          id: String(n.nodeId),
          type: typeof n.type === "string" ? n.type : undefined,
          data: (n.data && typeof n.data === "object" ? n.data : undefined) as Record<string, unknown> | undefined,
        })),
        edges: [],
        endpoints: [],
        events: [],
      },
    )) as Record<string, unknown>;
    expect(expanded.event).toBe("change");
    expect(expanded.route).toBeUndefined();

    const addRes = JSON.parse(
      String(
        await addWebPageActionTool.invoke(
          {
            webPageNodeId: "page-signup",
            sectionId: "sec-main",
            actionName: "onChangeEmail",
            event: "change",
            hookName: "email",
            hookCallMode: "setter",
            hookSetterName: "setEmail",
          },
          toolCfg,
        ),
      ),
    );
    expect(addRes.ok).toBe(true);
    expect(addRes.action.event).toBe("change");

    const blockedRes = JSON.parse(
      String(
        await addWebPageActionTool.invoke(
          {
            webPageNodeId: "page-signup",
            sectionId: "sec-main",
            actionName: "updateEmail",
            route: "/api/auth/updateEmail",
          },
          toolCfg,
        ),
      ),
    );
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.error).toBe("invalid_api_call_route");

    const actionRes = JSON.parse(
      String(
        await upsertWebPageActionTool.invoke(
          {
            webPageNodeId: "page-signup",
            sectionId: "sec-main",
            name: "watchEmail",
            event: "effect",
            effectConfig: { dependencies: ["email"], debounceMs: 250 },
            mountConfig: { strategy: "client", cacheMode: "no-store" },
            actionSteps: [{ type: "variable", name: "trimmed" }],
          },
          toolCfg,
        ),
      ),
    );
    expect(actionRes.ok).toBe(true);
    expect(actionRes.action.effectConfig).toEqual({ dependencies: ["email"], debounceMs: 250 });

    const compRes = JSON.parse(
      String(
        await upsertWebPageComponentTool.invoke(
          {
            webPageNodeId: "page-signup",
            sectionId: "sec-main",
            name: "EmailInput",
            component: "input",
            stateName: "email",
            actionName: "onChangeEmail",
            visibilityRule: { mode: "always" },
          },
          toolCfg,
        ),
      ),
    );
    expect(compRes.ok).toBe(true);
    expect(compRes.componentBinding.valueStateId).toBe("hook-email");
    expect(compRes.componentBinding.valueStateName).toBe("email");
    expect(compRes.componentBinding.valueSourceType).toBe("local");
    expect(compRes.componentBinding.triggerEvent).toBe("change");
    expect(compRes.componentBinding.visibilityRule).toEqual({ mode: "always" });

    const stateRes = JSON.parse(
      String(
        await upsertWebPageStateTool.invoke(
          {
            webPageNodeId: "page-signup",
            sectionId: "sec-main",
            name: "signupStatus",
            type: "string",
            defaultValue: "idle",
            description: "Status badge",
          },
          toolCfg,
        ),
      ),
    );
    expect(stateRes.ok).toBe(true);
    expect(stateRes.stateObject.defaultValue).toBe("idle");
    expect(stateRes.stateObject.description).toBe("Status badge");
  });

  it("redirects patch_node_data when given a sectionId and skips routeAndAccess on @/signup sub-item hook/action edits", async () => {
    mockStore.nodes.set("page-signup", {
      nodeId: "page-signup",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "/signup",
        route: "/signup",
        sections: [{ id: "sec-signup-main", name: "Main Content", actions: [], stateObjects: [] }],
      },
    });

    const patchRes = JSON.parse(
      String(
        await patchNodeDataTool.invoke(
          { nodeId: "sec-signup-main", dataPatch: { actions: [] } },
          toolCfg,
        ),
      ),
    );
    expect(patchRes.ok).toBe(false);
    expect(patchRes.error).toBe("section_id_not_node_id");
    expect(patchRes.message).toContain("page-signup");
    expect(patchRes.message).toContain("sec-signup-main");

    expect(
      planWebPageSubagents({
        instruction: "@/signup:Sections:Main-Content:Hooks do not have the proper actions to handle the updates",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/signup** [id: `page-signup`, type: `webPage`]",
      }),
    ).toEqual(["pageLocalHooks", "actionsAndEvents"]);
  });

  it("audits broken auth/signup pages with placeholder /api calls, duplicate signUpWithEmail actions, and card placeholders without input bindings", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "Web App",
            authNodeId: "auth-1",
            zones: [{ id: "public", name: "Public", handleId: "public-in", accessType: "public" }],
          },
        },
        {
          nodeId: "auth-1",
          type: "auth",
          position: { x: -200, y: 0 },
          data: { label: "BetterAuth", tableMappings: { userEntityId: "ent-user" } },
        },
        {
          nodeId: "page-signup",
          type: "webPage",
          position: { x: 250, y: 0 },
          data: {
            label: "/signup",
            route: "/signup",
            accessType: "public" as const,
            zoneId: "public",
            sections: [
              {
                id: "sec-main",
                name: "Main Content",
                localHooks: [
                  { id: "hk-1", name: "useEmail", hookType: "useState" as const },
                  { id: "hk-2", name: "usePassword", hookType: "useState" as const },
                ],
                actions: [
                  {
                    id: "act-1",
                    name: "signUpSubmit",
                    event: "click",
                    actionSteps: [
                      { id: "st-1", order: 1, type: "auth", authOperation: "signUpWithEmail" },
                      (() => {
                        const step = { id: "st-2", order: 2, type: "api_call" as const };
                        Object.assign(step, { route: "/api" });
                        return step;
                      })(),
                      { id: "st-4", order: 3, type: "api_call" },
                    ],
                  },
                  {
                    id: "act-2",
                    name: "signUpWithEmail",
                    event: "click",
                    actionSteps: [{ id: "st-3", order: 1, type: "auth", authOperation: "signUpWithEmail" }],
                  },
                ],
                componentBindings: [
                  { id: "cb-1", name: "card", componentType: "card" as const },
                  { id: "cb-2", name: "Sign Up", componentType: "button" as const },
                ],
              },
            ],
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "e-auth",
          source: "auth-1",
          target: "webapp-1",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
          type: "connection",
        },
        {
          edgeId: "e-signup",
          source: "webapp-1",
          target: "page-signup",
          sourceHandle: "public-in",
          targetHandle: "page-in",
          type: "connection",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(warnings.some((w) => w.includes('placeholder or built-in `api_call` route "/api"'))).toBe(true);
    expect(warnings.some((w) => w.includes("unconfigured `api_call` step"))).toBe(true);
    expect(warnings.some((w) => w.includes("duplicate `signUpWithEmail` actions"))).toBe(true);
    expect(warnings.some((w) => w.includes("no `input` component bindings"))).toBe(true);

    const directFiltered = filterAuditWarningsForDirectEdit(warnings, {
      isWebPageOrAuthEdit: true,
    });
    expect(directFiltered.some((w) => w.includes('placeholder or built-in `api_call` route "/api"'))).toBe(true);
    expect(directFiltered.some((w) => w.includes("unconfigured `api_call` step"))).toBe(true);
    expect(directFiltered.some((w) => w.includes("duplicate `signUpWithEmail` actions"))).toBe(true);
    expect(directFiltered.some((w) => w.includes("no `input` component bindings"))).toBe(true);
  });

  it("flags incomplete signInWithEmail action, locked /login page, missing local hooks, and bogus SignInForm bindings in audit + section traversal", async () => {
    const { formatWebPageSectionTraversal } = await import("../tools/canvasQuery");
    const brokenLoginNode = {
      nodeId: "page-login",
      id: "page-login",
      type: "webPage",
      position: { x: 250, y: 0 },
      data: {
        label: "/login",
        route: "/login",
        accessType: "private" as const,
        requireAuth: true,
        zoneId: "protected",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            actions: [
              {
                id: "act-1",
                name: "signInWithEmail",
                event: "submit",
                actionSteps: [
                  {
                    id: "astep-1",
                    order: 1,
                    type: "auth" as const,
                    authNodeId: "auth-1",
                    authOperation: "signInWithEmail" as const,
                  },
                ],
              },
            ],
            componentBindings: [
              {
                id: "comp-1",
                name: "SignInForm",
                label: "SignInForm",
                componentType: "signinform",
                triggerEvent: "add SignInForm",
              },
            ],
          },
        ],
      },
    };

    const traversal = formatWebPageSectionTraversal([brokenLoginNode], []);
    expect(traversal).toContain("access=private, zone=protected, requireAuth=true");
    expect(traversal).toContain("states: (none)");
    expect(traversal).toContain("hooks: (none)");
    expect(traversal).toContain("value=UNBOUND, action=UNBOUND");
    expect(traversal).toContain('trigger="add SignInForm"');
    expect(traversal).toContain("email=MISSING");
    expect(traversal).toContain("password=MISSING");
    expect(traversal).toContain("onSuccess=MISSING");
    expect(traversal).toContain("onError=MISSING");

    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WhatsApp WebApp",
            authNodeId: "auth-1",
            zones: [
              { id: "public", name: "Public", handleId: "public-in", accessType: "public" as const },
              { id: "protected", name: "Protected", handleId: "protected-in", accessType: "protected" as const },
            ],
          },
        },
        {
          nodeId: "auth-1",
          type: "auth",
          position: { x: -200, y: 0 },
          data: { label: "WhatsApp Auth", tableMappings: { userEntityId: "ent-user" } },
        },
        brokenLoginNode,
      ],
      rawEdges: [
        {
          edgeId: "e-auth",
          source: "auth-1",
          target: "webapp-1",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
          type: "connection",
        },
        {
          edgeId: "e-login",
          source: "webapp-1",
          target: "page-login",
          sourceHandle: "protected-in",
          targetHandle: "page-in",
          type: "connection",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(warnings.some((w) => w.includes("MUST be public"))).toBe(true);
    expect(warnings.some((w) => w.includes("email field binding"))).toBe(true);
    expect(warnings.some((w) => w.includes("password field binding"))).toBe(true);
    expect(warnings.some((w) => w.includes("success redirect"))).toBe(true);
    expect(warnings.some((w) => w.includes("error handling"))).toBe(true);
    expect(warnings.some((w) => w.includes("no local hooks/state"))).toBe(true);
    expect(warnings.some((w) => w.includes('unrecognized componentType "signinform"'))).toBe(true);
    expect(warnings.some((w) => w.includes('invalid triggerEvent "add SignInForm"'))).toBe(true);
  });

  it("allows shadcn input-group and its sub-components in auth page structure audit", async () => {
    const { auditAuthWebPageStructure } = await import(
      "../tools/gateway-and-auth/web-page/authPageGuard"
    );
    const warnings = auditAuthWebPageStructure({
      id: "page-login-ig",
      type: "webPage",
      data: {
        label: "/login",
        route: "/login",
        accessType: "public",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            localHooks: [{ id: "h1", name: "email" }],
            componentBindings: [
              { id: "c1", name: "Input-group", componentType: "input-group" },
              { id: "c2", name: "Email Input", componentType: "input-group-input" },
              { id: "c3", name: "Notes", componentType: "input-group-textarea" },
              { id: "c4", name: "Addon", componentType: "input-group-addon" },
              { id: "c5", name: "Toggle", componentType: "input-group-button" },
              { id: "c6", name: "Prefix", componentType: "input-group-text" },
            ],
          },
        ],
      },
    });
    expect(warnings.some((w) => w.includes("unrecognized componentType"))).toBe(false);
  });

  it("allows valid studio display and container component types including icon on auth pages", async () => {
    const { auditAuthWebPageStructure } = await import(
      "../tools/gateway-and-auth/web-page/authPageGuard"
    );
    const warnings = auditAuthWebPageStructure({
      id: "page-login-icons",
      type: "webPage",
      data: {
        label: "/login",
        route: "/login",
        accessType: "public",
        sections: [
          {
            id: "sec-main",
            name: "Login Form",
            localHooks: [{ id: "h1", name: "email" }],
            componentBindings: [
              { id: "i1", name: "Brand Icon", componentType: "icon" },
              { id: "i2", name: "Logo", componentType: "image" },
              { id: "i3", name: "Spinner", componentType: "spinner" },
              { id: "i4", name: "Card Header", componentType: "card-header" },
              { id: "i5", name: "OTP", componentType: "input-otp" },
              { id: "f1", name: "Email", componentType: "input" },
            ],
          },
        ],
      },
    });
    expect(warnings.some((w) => w.includes("unrecognized componentType"))).toBe(false);
  });

  it("flags signInWithEmail auth steps that map authEmailSource/authPasswordSource to e.currentTarget.email/password", async () => {
    const { auditAuthWebPageStructure } = await import(
      "../tools/gateway-and-auth/web-page/authPageGuard"
    );
    const warnings = auditAuthWebPageStructure({
      id: "page-login",
      type: "webPage",
      data: {
        label: "/login",
        route: "/login",
        accessType: "public",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            localHooks: [
              { id: "h-1", name: "email", hookType: "useState" },
              { id: "h-2", name: "password", hookType: "useState" },
            ],
            actions: [
              {
                id: "act-1",
                name: "handleLoginSubmit",
                event: "submit",
                actionSteps: [
                  {
                    id: "astep-1",
                    order: 1,
                    type: "auth",
                    authOperation: "signInWithEmail",
                    authEmailSource: {
                      kind: "event_target",
                      targetRef: "currentTarget",
                      propPath: "email",
                    },
                    authPasswordSource: {
                      kind: "event_target",
                      targetRef: "currentTarget",
                      propPath: "password",
                    },
                    onSuccessSteps: [{ id: "nav-1", order: 1, type: "navigation", targetRoute: "/chat" }],
                    onErrorSteps: [{ id: "not-1", order: 1, type: "notification", notifyMessage: "Failed" }],
                  },
                ],
              },
            ],
          },
        ],
      },
    });

    expect(warnings.some((w) => w.includes("authEmailSource") && w.includes("e.currentTarget.email"))).toBe(true);
    expect(warnings.some((w) => w.includes("authPasswordSource") && w.includes("e.currentTarget.password"))).toBe(true);
  });

  it("resolves raw hook UUIDs in buildSectionComponents into local hook variable names and hook source IDs", async () => {
    const { buildSectionComponents } = await import(
      "../tools/gateway-and-auth/web-page/upsertWebPageSectionTool"
    );
    const emailHookId = "hook-9855c135-839e-4636-be46-6c7cb1234567";
    const components = buildSectionComponents(
      [
        {
          name: "EmailInput",
          label: "EmailInput",
          component: "input",
          stateName: emailHookId,
          propMappings: {
            valueBinding: emailHookId,
            labelBinding: "Email",
          },
        },
      ],
      [],
      [],
      [
        {
          id: emailHookId,
          name: "email",
          hookType: "useState",
          initialValue: '""',
        },
      ],
      {
        sectionId: "sec-main",
        sectionName: "Main Content",
        pageId: "page-login",
        pageLabel: "/login",
        sectionLocalHookIds: new Set([emailHookId]),
      },
    );

    const emailComp = components[0] as {
      valueStateId?: string;
      valueStateName?: string;
      valueSourceType?: string;
      propMappings?: Record<string, unknown>;
    };
    expect(emailComp.valueStateId).toBe(emailHookId);
    expect(emailComp.valueStateName).toBe("email");
    expect(emailComp.valueSourceType).toBe("local");
    expect(emailComp.propMappings?.valueBinding).toBe("email");
    expect(emailComp.propMappings?.valueStoreId).toBe("local:section:sec-main");
    expect(emailComp.propMappings?.valueStoreName).toBe("Main Content Hooks");
  });

  it("scopes directCanvasEdit WebPage Architect + Verifier to directEditPlan and suppresses unrelated auth audit findings", async () => {
    const architectPrompts: string[] = [];
    let architectTurn = 0;

    const architectLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        const promptText = msgs.map((m) => String(m?.content ?? "")).join("\n");
        architectPrompts.push(promptText);
        architectTurn += 1;

        if (promptText.includes("WebPage Implementation Verifier")) {
          return new AIMessage(
            JSON.stringify({
              passed: true,
              missingItems: [],
              summary: "Verified requested local state hooks on /login Main Content section.",
            }),
          );
        }

        if (architectTurn === 1) {
          return new AIMessage(
            JSON.stringify({
              planSummary: "1. pageLocalHooks: add email/password useState hooks on /login Main Content",
              action: "dispatch",
              subagent: "pageLocalHooks",
              instruction: "Add local state hooks to Main Content section on /login (page-login).",
            }),
          );
        }

        return new AIMessage(
          JSON.stringify({
            planSummary: "Requested hooks added; ready to verify.",
            action: "verify",
            rationale: "All 3 direct edit steps completed.",
          }),
        );
      },
    });

    const builderLlm = z.custom<SupportedChatModel>().parse({
      bindTools: () => ({
        invoke: async () =>
          new AIMessage("Added email and password useState hooks to Main Content on /login."),
      }),
    });

    const loginSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            route: "/login",
            label: "Login",
            sections: [
              {
                id: "sec-main",
                name: "Main Content",
                actions: [],
                stateObjects: [],
                componentBindings: [],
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
    };

    const result = await runWebPageCoordinatorStep({
      state: makeBaseState({
        directCanvasEdit: true,
        directEditPlan: [
          {
            id: "step-1",
            order: 1,
            title: "Inspect /login page and Main Content section",
            operation: "inspect",
            status: "in_progress",
          },
          {
            id: "step-2",
            order: 2,
            title: "Add local state hooks to Main Content section",
            operation: "update",
            status: "pending",
          },
          {
            id: "step-3",
            order: 3,
            title: "Verify state hooks configured on /login",
            operation: "verify",
            status: "pending",
          },
        ],
        activeSpecialistTask: {
          specialist: "webPage",
          instruction: "Add state hooks to the /login web page.",
          targetNodeIds: ["page-login"],
        },
        messages: [new HumanMessage("Add state hooks to the /login web page.")],
      }),
      config: {},
      builderLlm,
      architectLlm,
      loadFreshCanvasContext: async () => ({
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page-login`, type: `webPage`]",
        snapshot: loginSnapshot,
      }),
    });

    expect(architectPrompts.length).toBe(3);
    // Neither architect nor verifier should receive unrelated auth action audit findings
    for (const prompt of architectPrompts) {
      expect(prompt).not.toContain('NO `type: "auth"` action');
      expect(prompt).not.toContain("PROGRAMMATIC AUDIT FINDINGS");
    }
    expect(architectPrompts[0]).toContain("Scope your work STRICTLY to the Assigned Task");
    expect(architectPrompts[2]).toContain("TARGETED DIRECT EDIT VERIFICATION");
    expect(result.activeSpecialistTask?.activeWebPageSubagent).toBeUndefined();
    expect(result.completedSpecialistSteps?.[0]?.specialist).toBe("webPage");
  });

  it("supports WebPage Architect -> read-only pageLocalHooks inspection -> actionsAndEvents delegation without mutation nudge", async () => {
    const loginSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            accessType: "public",
            zoneId: "public",
            renderMode: "client",
          },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const architectDecisions = [
      {
        planSummary: "1. Inspect hooks on /login. 2. Add hook_call actions.",
        action: "dispatch" as const,
        subagent: "pageLocalHooks" as const,
        instruction:
          "Inspect hooks on /login using get_webpage_hooks (pass includeAll: true) and report exact sectionId, hook id, name, hookType, and setterName without mutating.",
      },
      {
        planSummary: "1. Inspected hooks. 2. Create hook_call actions.",
        action: "dispatch" as const,
        subagent: "actionsAndEvents" as const,
        instruction:
          "Create change actions using hook_call for email (setEmail) in sec-main on /login.",
      },
      {
        planSummary: "Verified.",
        action: "verify" as const,
        rationale: "All actions created.",
      },
    ];
    let architectIdx = 0;
    const architectCapturedPrompts: string[] = [];
    const architectLlm = createWebPageMockLlm({
      onStructured: (input) => {
        const msgs = Array.isArray(input) ? input : [];
        architectCapturedPrompts.push(
          String((msgs[0] as { content?: unknown })?.content ?? ""),
        );
        if (architectIdx < architectDecisions.length) {
          return architectDecisions[architectIdx++]!;
        }
        return { passed: true, missingItems: [], summary: "Done." };
      },
    });

    let builderCallCount = 0;
    const boundToolSets: string[][] = [];
    const builderLlm = createWebPageMockLlm({
      onBindTools: (tools) => {
        boundToolSets.push(
          tools.map((t) =>
            typeof t === "object" && t !== null && "name" in t ? String(t.name ?? "") : "",
          ),
        );
      },
      onToolsInvoke: () => {
        builderCallCount += 1;
        if (builderCallCount === 1) {
          // Read-only inspection finishes cleanly with summary (no mutation nudge)
          return new AIMessageChunk(
            "Found 3 localHooks in Main Content (sectionId=sec-main): email (id=hook-1, setter=setEmail), password (id=hook-2, setter=setPassword), showPassword (id=hook-3, setter=setShowPassword).",
          );
        }
        return new AIMessageChunk("Created change actions for email, password, and showPassword.");
      },
    });

    const result = await runWebPageCoordinatorStep({
      state: makeBaseState({
        directCanvasEdit: true,
        directEditDomains: ["webPage"],
        activeSpecialistTask: {
          specialist: "webPage",
          instruction: "Add actions to update the hook state vars on /login.",
          targetNodeIds: ["page-login"],
        },
        messages: [new HumanMessage("@/login add actions to update the hook state vars")],
      }),
      config: {},
      builderLlm,
      architectLlm,
      loadFreshCanvasContext: async () => ({
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page-login`, type: `webPage`]",
        snapshot: loginSnapshot,
      }),
    });

    // Architect called 3 times (dispatch hooks inspect, dispatch actions, verify) + 1 verifier call
    expect(architectCapturedPrompts.length).toBe(4);
    expect(architectCapturedPrompts[0]).toContain("ON-DEMAND INSPECTION & FILTERING");
    // Second architect turn sees the hook summary returned by pageLocalHooks
    expect(architectCapturedPrompts[1]).toContain("sectionId=sec-main");
    expect(architectCapturedPrompts[1]).toContain("setEmail");
    // pageLocalHooks received get_webpage_hooks; actionsAndEvents received get_webpage_actions + get_webpage_hooks
    expect(boundToolSets[0]).toContain("get_webpage_hooks");
    expect(boundToolSets[1]).toContain("get_webpage_actions");
    expect(boundToolSets[1]).toContain("get_webpage_hooks");
    // Read-only inspection returned on first call without triggering mutation nudge
    expect(builderCallCount).toBe(2);
    expect(String(result.messages[0]?.content ?? "")).toContain("Created change actions");
    expect(result.completedSpecialistSteps?.[0]?.outcomeSummary).toContain("[pageLocalHooks]");
  });

  it("keeps canvasAgent as activeBuilder across tool loops, preserves activeSpecialistTask on resume, and emits webpage_subagent start once per dispatch", async () => {
    const loginSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "auth-1",
          nodeId: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          data: { label: "BetterAuth" },
        },
        {
          id: "webapp-1",
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 200, y: 0 },
          data: { label: "WebApp", authNodeId: "auth-1" },
        },
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 400, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            accessType: "public",
            zoneId: "public",
            renderMode: "client",
          },
        },
      ],
      rawEdges: [
        {
          id: "e-auth",
          edgeId: "e-auth",
          source: "auth-1",
          target: "webapp-1",
          type: "connection",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    capturedCustomEvents.length = 0;

    let architectCallCount = 0;
    const semanticLlm = createWebPageMockLlm({
      onStructured: (input) => {
        const text = Array.isArray(input)
          ? input.map((m) => String((m as { content?: unknown })?.content ?? "")).join("\n")
          : "";
        if (text.includes("Direct Canvas Edit Validator & Planner")) {
          return {
            isValid: true,
            needsClarification: false,
            steps: [
              {
                title: "Inspect /login page hooks",
                operation: "inspect",
                target: "/login",
              },
            ],
          };
        }
        if (text.includes("WebPage Implementation Verifier")) {
          return { passed: true, missingItems: [], summary: "Verified." };
        }
        architectCallCount += 1;
        return architectCallCount === 1
          ? {
              planSummary: "1. Inspect /login hooks.",
              action: "dispatch",
              subagent: "pageLocalHooks",
              instruction: "Inspect all local hooks on /login using get_webpage_hooks.",
            }
          : {
              planSummary: "Completed inspection.",
              action: "verify",
              rationale: "Hooks inspected.",
            };
      },
    });

    let builderCallCount = 0;
    const builderLlm = createWebPageMockLlm({
      onStructured: () => ({
        isValid: true,
        needsClarification: false,
        steps: [
          {
            title: "Inspect /login page hooks",
            operation: "inspect",
            target: "/login",
          },
        ],
      }),
      onToolsInvoke: () => {
        builderCallCount += 1;
        if (builderCallCount === 1) {
          return new AIMessageChunk({
            content: "",
            tool_calls: [
              {
                id: "tc_hooks_1",
                name: "get_webpage_hooks",
                args: { webPageNodeId: "page-login", includeAll: true },
              },
            ],
          });
        }
        return new AIMessageChunk("Found email and password hooks in sec-main.");
      },
    });

    const { canvasAgent } = createCanvasBuilderNodes(builderLlm, semanticLlm);
    const initialState = makeBaseState({
      projectId: "",
      convexUrl: "",
      directCanvasEdit: true,
      directEditDomains: ["webPage", "auth"],
      canvasSnapshot: loginSnapshot,
      canvasStateContext: formatCanvasState({
        nodes: loginSnapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: loginSnapshot.rawEdges.map((e) => ({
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
        identityProviders: [],
        testCases: [],
      }),
      referencedEntities: [
        {
          kind: "node",
          id: "page-login",
          nodeType: "webPage",
          name: "/login",
        },
      ],
      messages: [new HumanMessage("fix the actions on @/login")],
    });

    const firstRes = await canvasAgent(initialState, {});
    expect(firstRes.activeBuilder).toBe("canvasAgent");
    const firstTask =
      "activeSpecialistTask" in firstRes ? firstRes.activeSpecialistTask : undefined;
    expect(firstTask?.activeWebPageSubagent).toBe("pageLocalHooks");
    expect(firstTask?.webPageDispatchCount).toBe(1);

    const stateAfterTools = makeBaseState({
      ...initialState,
      ...firstRes,
      messages: [
        ...initialState.messages,
        ...(firstRes.messages ?? []),
        new ToolMessage({
          tool_call_id: "tc_hooks_1",
          name: "get_webpage_hooks",
          content: "Main Content (sec-main): email, password",
        }),
      ],
    });
    expect(afterTools(stateAfterTools)).toBe("canvasAgent");

    const secondRes = await canvasAgent(stateAfterTools, {});
    expect(secondRes.activeBuilder).toBe("canvasAgent");
    const secondTask =
      "activeSpecialistTask" in secondRes ? secondRes.activeSpecialistTask : undefined;
    expect(secondTask).toBeNull();
    // Should route through reflectAgent (not webPageAgent -> verifyAgent)
    const stateAfterDone = makeBaseState({
      ...stateAfterTools,
      ...secondRes,
      messages: [...stateAfterTools.messages, ...(secondRes.messages ?? [])],
    });
    expect(shouldContinue(stateAfterDone)).toBe("reflectAgent");

    // WebPage Hooks Subagent emitted start ONCE and end ONCE with matching runId
    const hookEvents = capturedCustomEvents
      .filter((e) => e.name === "webpage_subagent" && e.data.agent === "webPageHooksAgent")
      .map((e) => e.data);
    expect(hookEvents.filter((e) => e.phase === "start")).toHaveLength(1);
    expect(hookEvents.filter((e) => e.phase === "end")).toHaveLength(1);
    expect(hookEvents[0]?.runId).toBe(hookEvents[1]?.runId);
  });

  it("enforces handle<Subject><Event> naming convention in prompts/audit and prevents event='click' on useState field value updates", async () => {
    const {
      auditSectionActionTriggersAndNaming,
      isCanonicalWebPageActionName,
      resolveWebPageActionTriggerEvent,
    } = await import("../tools/gateway-and-auth/web-page/webPageActionConvention");
    const { SPECIALIST_CONFIGS } = await import("../agent/nodes/specialists");

    expect(WEBPAGE_SUBAGENT_CONFIGS.actionsAndEvents.systemPrompt).toContain("handleNameChange");
    expect(WEBPAGE_SUBAGENT_CONFIGS.actionsAndEvents.systemPrompt).toContain("handleSubmit");
    expect(SPECIALIST_CONFIGS.webPage.systemPrompt).toContain("handleNameChange");
    expect(SPECIALIST_CONFIGS.webPage.systemPrompt).toContain("handleSubmit");

    // 1. useState setter reading event_target.value never resolves to "click"
    expect(
      resolveWebPageActionTriggerEvent({
        rawEvent: "click",
        actionName: "handleNameChange",
        actionSteps: [
          {
            type: "hook_call",
            hookCallMode: "setter",
            hookName: "name",
            hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
          },
        ],
      }),
    ).toBe("change");

    // Omitted event with non-matching name still resolves to "change" for setter + event_target.value
    expect(
      resolveWebPageActionTriggerEvent({
        actionName: "nameFieldUpdate",
        actionSteps: [
          {
            type: "hook_call",
            hookCallMode: "setter",
            hookName: "name",
            hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
          },
        ],
      }),
    ).toBe("change");

    // Button click setting a literal boolean (e.g. modal open) or toggling preserves "click"
    expect(
      resolveWebPageActionTriggerEvent({
        rawEvent: "click",
        actionName: "handleOpenModalClick",
        componentTypes: ["button"],
        actionSteps: [
          {
            type: "hook_call",
            hookCallMode: "setter",
            hookName: "isOpen",
            hookValueSource: { kind: "literal", value: true },
          },
        ],
      }),
    ).toBe("click");

    // 2. add_web_page_action & upsert_web_page_section coerce accidental "click" on useState field update to "change"
    mockStore.nodes.set("page-profile", {
      nodeId: "page-profile",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "/profile",
        route: "/profile",
        accessType: "private",
        sections: [
          {
            id: "sec-profile",
            name: "Profile Form",
            localHooks: [
              { id: "hk-name", name: "name", hookType: "useState", setterName: "setName", valueType: "string" },
              { id: "hk-open", name: "isOpen", hookType: "useState", setterName: "setIsOpen", valueType: "boolean" },
            ],
            actions: [],
            stateObjects: [],
            componentBindings: [],
          },
        ],
      },
    });

    const addFieldRes = JSON.parse(
      String(
        await addWebPageActionTool.invoke(
          {
            webPageNodeId: "page-profile",
            sectionId: "sec-profile",
            actionName: "handleNameChange",
            event: "click",
            hookName: "name",
            hookCallMode: "setter",
            hookSetterName: "setName",
            componentType: "input",
          },
          toolCfg,
        ),
      ),
    );
    expect(addFieldRes.ok).toBe(true);
    expect(addFieldRes.action.event).toBe("change");
    expect(addFieldRes.componentBinding.triggerEvent).toBe("change");

    const addModalClickRes = JSON.parse(
      String(
        await addWebPageActionTool.invoke(
          {
            webPageNodeId: "page-profile",
            sectionId: "sec-profile",
            actionName: "handleOpenModalClick",
            event: "click",
            hookName: "isOpen",
            hookCallMode: "setter",
            hookSetterName: "setIsOpen",
            hookValueSource: { kind: "literal", value: true },
            buttonLabel: "Edit Profile",
            componentType: "button",
          },
          toolCfg,
        ),
      ),
    );
    expect(addModalClickRes.ok).toBe(true);
    expect(addModalClickRes.action.event).toBe("click");

    // 3. Naming convention validator + audit checks
    expect(isCanonicalWebPageActionName("handleNameChange", "change")).toBe(true);
    expect(isCanonicalWebPageActionName("handleSubmit", "submit")).toBe(true);
    expect(isCanonicalWebPageActionName("handleLoginSubmit", "submit")).toBe(true);
    expect(isCanonicalWebPageActionName("handleDeleteClick", "click")).toBe(true);
    expect(isCanonicalWebPageActionName("handleMount", "onMount")).toBe(true);
    expect(isCanonicalWebPageActionName("loadTasks", "onMount")).toBe(true);
    expect(isCanonicalWebPageActionName("signInWithEmail", "submit", { hasAuthStep: true })).toBe(true);
    expect(isCanonicalWebPageActionName("onChangeEmail", "change")).toBe(false);
    expect(isCanonicalWebPageActionName("updateName", "change")).toBe(false);
    expect(isCanonicalWebPageActionName("submitForm", "submit")).toBe(false);

    const auditIssues = auditSectionActionTriggersAndNaming({
      pageLabel: "/profile",
      pageId: "page-profile",
      sectionName: "Profile Form",
      actions: [
        {
          id: "act-bad-trigger",
          name: "handleBioChange",
          event: "click",
          actionSteps: [
            {
              type: "hook_call",
              hookCallMode: "setter",
              hookName: "bio",
              hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
            },
          ],
        },
        {
          id: "act-bad-name",
          name: "updateTitle",
          event: "change",
          actionSteps: [
            {
              type: "hook_call",
              hookCallMode: "setter",
              hookName: "title",
              hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
            },
          ],
        },
      ],
      componentBindings: [],
      checkNamingConvention: true,
    });
    expect(auditIssues.some((i) => i.includes('action "handleBioChange"') && i.includes('event="change"'))).toBe(true);
    expect(auditIssues.some((i) => i.includes('action "updateTitle"') && i.includes("rename_web_page_action"))).toBe(true);

    // auditCanvasInvariants also flags hook_call field updates left on event="click"
    const invariantWarnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "page-bad",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "/bad",
            route: "/bad",
            sections: [
              {
                id: "sec-1",
                name: "Form",
                localHooks: [{ id: "hk-1", name: "name", hookType: "useState" as const }],
                actions: [
                  {
                    id: "act-1",
                    name: "handleNameChange",
                    event: "click",
                    actionSteps: [
                      {
                        id: "st-1",
                        order: 1,
                        type: "hook_call",
                        hookNodeId: "local:section:sec-1",
                        hookId: "hk-1",
                        hookName: "name",
                        hookCallMode: "setter" as const,
                        hookSetterName: "setName",
                        hookValueSource: {
                          kind: "event_target" as const,
                          targetRef: "currentTarget" as const,
                          propPath: "value",
                        },
                      },
                    ],
                  },
                ],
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
    expect(
      invariantWarnings.some((w) => w.includes('action "handleNameChange"') && w.includes('event="change"')),
    ).toBe(true);
  });

  it("separates upsert_web_page_hook/remove_web_page_hook from upsert_web_page_section, reads filtered slices from state.webPageSliceCache, and fast-paths single-slice direct edits", async () => {
    // 1. Subagent tool separation: only sectionShell owns upsert_web_page_section
    expect(WEBPAGE_SUBAGENT_CONFIGS.pageLocalHooks.tools.map((t) => t.name)).toContain(
      "upsert_web_page_hook",
    );
    expect(WEBPAGE_SUBAGENT_CONFIGS.pageLocalHooks.tools.map((t) => t.name)).toContain(
      "remove_web_page_hook",
    );
    expect(WEBPAGE_SUBAGENT_CONFIGS.pageLocalHooks.tools.map((t) => t.name)).not.toContain(
      "upsert_web_page_section",
    );
    expect(WEBPAGE_SUBAGENT_CONFIGS.actionsAndEvents.tools.map((t) => t.name)).not.toContain(
      "upsert_web_page_section",
    );
    expect(WEBPAGE_SUBAGENT_CONFIGS.sectionState.tools.map((t) => t.name)).not.toContain(
      "upsert_web_page_section",
    );
    expect(WEBPAGE_SUBAGENT_CONFIGS.sectionShell.tools.map((t) => t.name)).toContain(
      "upsert_web_page_section",
    );

    // 2. Shell-only upsert_web_page_section skips action-body generator LLM call
    const sectionGen = getActionBodyGenerator("upsert_web_page_section")!;
    expect(
      sectionGen.hasRequiredStructure({
        webPageNodeId: "page-login",
        name: "Login Form",
        renderMode: "client",
      }),
    ).toBe(true);

    // 3. Dedicated upsert_web_page_hook and remove_web_page_hook preserve sibling actions/components
    mockStore.nodes.set("page-login-hooks", {
      nodeId: "page-login-hooks",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "/login",
        route: "/login",
        accessType: "public",
        sections: [
          {
            id: "sec-login",
            name: "Login Form",
            renderMode: "client",
            localHooks: [],
            actions: [
              {
                id: "act-existing",
                name: "handleEmailChange",
                event: "change",
                actionSteps: [],
              },
            ],
            stateObjects: [],
            componentBindings: [],
          },
        ],
      },
    });

    const addHookRes = JSON.parse(
      String(
        await upsertWebPageHookTool.invoke(
          {
            webPageNodeId: "page-login-hooks",
            sectionId: "sec-login",
            name: "isSubmitting",
            hookType: "useState",
            valueType: "boolean",
            setterName: "setIsSubmitting",
            initialValue: "false",
          },
          toolCfg,
        ),
      ),
    );
    expect(addHookRes.ok).toBe(true);
    expect(addHookRes.hook.name).toBe("isSubmitting");
    const updatedNodeAfterHook = mockStore.nodes.get("page-login-hooks")?.data as {
      sections: Array<{ actions: unknown[]; localHooks: Array<{ name: string }> }>;
    };
    expect(updatedNodeAfterHook.sections[0]?.actions).toHaveLength(1);
    expect(updatedNodeAfterHook.sections[0]?.localHooks.map((h) => h.name)).toEqual([
      "isSubmitting",
    ]);

    const removeHookRes = JSON.parse(
      String(
        await removeWebPageHookTool.invoke(
          {
            webPageNodeId: "page-login-hooks",
            sectionId: "sec-login",
            hookName: "isSubmitting",
          },
          toolCfg,
        ),
      ),
    );
    expect(removeHookRes.ok).toBe(true);
    const updatedNodeAfterRemove = mockStore.nodes.get("page-login-hooks")?.data as {
      sections: Array<{ actions: unknown[]; localHooks: unknown[] }>;
    };
    expect(updatedNodeAfterRemove.sections[0]?.actions).toHaveLength(1);
    expect(updatedNodeAfterRemove.sections[0]?.localHooks).toHaveLength(0);

    // 4. planWebPageSubagents does NOT trigger routeAndAccess for adding a submit action on an existing /login page
    expect(
      planWebPageSubagents({
        instruction: "shall we add a new action to submit the login form?",
        liveCanvas: "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page-login`, type: `webPage`]",
      }),
    ).toEqual(["actionsAndEvents"]);

    // 5. State-backed webPageSliceCache serves filtered get_webpage_hooks & get_webpage_actions without touching Convex
    const cachedSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            accessType: "public",
            zoneId: "public",
            renderMode: "client",
          },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    const cacheCfg = {
      configurable: {
        state: makeBaseState({
          projectId: "",
          convexUrl: "",
          canvasSnapshot: cachedSnapshot,
          canvasRevision: 7,
          webPageSliceCache: {
            "page-login": {
              revision: 7,
              slices: ["sections", "hooks", "actions", "componentBindings", "realtimeConnections"],
              data: {
                sections: [
                  {
                    id: "sec-login",
                    name: "Login Form",
                    renderMode: "client",
                    localHooks: [
                      { id: "hk-1", name: "email", hookType: "useState", setterName: "setEmail", valueType: "string" },
                      { id: "hk-2", name: "password", hookType: "useState", setterName: "setPassword", valueType: "string" },
                    ],
                    actions: [
                      { id: "act-1", name: "handleEmailChange", event: "change", actionSteps: [] },
                    ],
                    componentBindings: [],
                    stateObjects: [],
                  },
                ],
              },
            },
          },
        }),
      },
    };
    const cachedHookOut = await getWebPageHooksTool.invoke(
      { webPageNodeId: "/login", names: ["email"] },
      cacheCfg,
    );
    expect(cachedHookOut).toContain("Showing 1 of 2 hooks");
    expect(cachedHookOut).toContain("email:useState");
    expect(cachedHookOut).not.toContain("password:useState");

    const cachedActionOut = await getWebPageActionsTool.invoke(
      { webPageNodeId: "/login" },
      cacheCfg,
    );
    expect(cachedActionOut).toContain("handleEmailChange");

    // 6. Single-slice direct edit fast path skips planDirectCanvasEdit, WebPage Architect, and WebPage Verifier
    let semanticCalls = 0;
    const semanticLlm = createWebPageMockLlm({
      onStructured: () => {
        semanticCalls += 1;
        return {};
      },
    });

    let builderCalls = 0;
    let capturedSystemPrompt = "";
    const builderLlm = createWebPageMockLlm({
      onToolsInvoke: (input) => {
        const msgs = Array.isArray(input) ? input : [];
        builderCalls += 1;
        capturedSystemPrompt = String((msgs[0] as { content?: unknown })?.content ?? "");
        if (builderCalls === 1) {
          return new AIMessageChunk({
            content: "",
            tool_calls: [
              {
                id: "tc_submit_1",
                name: "upsert_web_page_action",
                args: {
                  webPageNodeId: "page-login",
                  sectionId: "sec-login",
                  name: "handleSubmit",
                  event: "submit",
                  actionSteps: [{ type: "auth", authOperation: "signInWithEmail" }],
                },
              },
            ],
          });
        }
        return new AIMessageChunk("Added handleSubmit auth action to Login Form on /login.");
      },
    });

    const hydratedLoginSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "auth-1",
          nodeId: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          data: { label: "BetterAuth" },
        },
        {
          id: "webapp-1",
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 200, y: 0 },
          data: { label: "WebApp", authNodeId: "auth-1" },
        },
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 400, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            accessType: "public",
            zoneId: "public",
            renderMode: "client",
            sections: [
              {
                id: "sec-login",
                name: "Login Form",
                renderMode: "client",
                localHooks: [
                  { id: "hk-1", name: "email", hookType: "useState", setterName: "setEmail", valueType: "string" },
                ],
                actions: [],
                stateObjects: [],
                componentBindings: [],
              },
            ],
          },
        },
      ],
      rawEdges: [
        {
          id: "e-auth",
          edgeId: "e-auth",
          source: "auth-1",
          target: "webapp-1",
          type: "connection",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const { canvasAgent } = createCanvasBuilderNodes(builderLlm, semanticLlm);
    const fastState = makeBaseState({
      projectId: "",
      convexUrl: "",
      directCanvasEdit: true,
      directEditDomains: ["webPage", "auth"],
      canvasSnapshot: hydratedLoginSnapshot,
      canvasRevision: 7,
      canvasStateContext: formatCanvasState({
        nodes: hydratedLoginSnapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: hydratedLoginSnapshot.rawEdges.map((e) => ({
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
        identityProviders: [],
        testCases: [],
      }),
      referencedEntities: [
        {
          kind: "node",
          id: "page-login",
          nodeType: "webPage",
          name: "/login",
        },
      ],
      messages: [new HumanMessage("shall we add a new action to submit the login form?")],
    });

    const pass1 = await canvasAgent(fastState, {});
    // Zero Architect / Planner LLM calls; compact index injected without dumping full hook definitions
    expect(semanticCalls).toBe(0);
    expect(builderCalls).toBe(1);
    expect(capturedSystemPrompt).toContain("WebPage Actions & Events Subagent");
    expect(capturedSystemPrompt).toContain('CACHED WEBPAGE SECTION INDEX');
    expect(capturedSystemPrompt).toContain('id=sec-login');
    const pass1Task =
      "activeSpecialistTask" in pass1 ? pass1.activeSpecialistTask : undefined;
    expect(pass1Task?.activeWebPageSubagent).toBe("actionsAndEvents");
    expect(pass1Task?.webPageSubagentQueue).toEqual([]);

    const pass2State = makeBaseState({
      ...fastState,
      ...pass1,
      messages: [
        ...fastState.messages,
        ...(pass1.messages ?? []),
        new ToolMessage({
          tool_call_id: "tc_submit_1",
          name: "upsert_web_page_action",
          content: JSON.stringify({ ok: true, action: { id: "act-submit", name: "handleSubmit" } }),
        }),
      ],
    });
    const pass2 = await canvasAgent(pass2State, {});
    expect(semanticCalls).toBe(0);
    expect(builderCalls).toBe(2);
    const pass2Task =
      "activeSpecialistTask" in pass2 ? pass2.activeSpecialistTask : undefined;
    expect(pass2Task).toBeNull();
    expect(
      shouldContinue(
        makeBaseState({
          ...pass2State,
          ...pass2,
          messages: [...pass2State.messages, ...(pass2.messages ?? [])],
        }),
      ),
    ).toBe("__end__");
  });

  it("passes referenced actionStep/action IDs and pre-extracted target action details directly to actionsAndEvents without dumping sibling actions", async () => {
    let capturedPrompt = "";
    const builderLlm = createWebPageMockLlm({
      onToolsInvoke: (input) => {
        const msgs = Array.isArray(input) ? input : [];
        capturedPrompt = String((msgs[0] as { content?: unknown })?.content ?? "");
        return new AIMessageChunk({
          content: "",
          tool_calls: [
            {
              id: "tc_step_edit",
              name: "upsert_web_page_action",
              args: {
                webPageNodeId: "page-login",
                sectionId: "sec-login",
                id: "act-submit",
                name: "handleSubmit",
                event: "submit",
                actionSteps: [{ type: "auth", authOperation: "signInWithEmail" }],
              },
            },
          ],
        });
      },
    });

    const semanticLlm = createWebPageMockLlm({
      onStructured: () => ({}),
    });

    const snapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "auth-1",
          nodeId: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          data: { label: "BetterAuth" },
        },
        {
          id: "webapp-1",
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 200, y: 0 },
          data: { label: "WebApp", authNodeId: "auth-1" },
        },
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 400, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            accessType: "public",
            zoneId: "public",
            renderMode: "client",
            sections: [
              {
                id: "sec-login",
                name: "Login Form",
                renderMode: "client",
                actions: [
                  {
                    id: "act-other",
                    name: "handleEmailChange",
                    event: "change",
                    actionSteps: [{ id: "st-other", type: "hook_call", hookName: "email", order: 2 }],
                  },
                  {
                    id: "act-submit",
                    name: "handleSubmit",
                    event: "submit",
                    actionSteps: [{ id: "st-hook-1", type: "hook_call", hookName: "isSubmitting", order: 4 }],
                  },
                ],
                stateObjects: [],
                componentBindings: [],
              },
            ],
          },
        },
      ],
      rawEdges: [
        {
          id: "e-auth",
          edgeId: "e-auth",
          source: "auth-1",
          target: "webapp-1",
          type: "connection",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const { canvasAgent } = createCanvasBuilderNodes(builderLlm, semanticLlm);
    await canvasAgent(
      makeBaseState({
        projectId: "",
        convexUrl: "",
        directCanvasEdit: true,
        directEditDomains: ["webPage"],
        canvasSnapshot: snapshot,
        canvasRevision: 1,
        canvasStateContext: formatCanvasState({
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
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        }),
        referencedEntities: [
          {
            kind: "subItem",
            subKind: "actionStep",
            id: "st-hook-1",
            name: "1. hook_call",
            path: "/login > Sections > Login Form > Actions > handleSubmit > Action Steps > 1. hook_call",
            parentNodeId: "page-login",
            parentNodeName: "/login",
            parentNodeType: "webPage",
            ancestorIds: ["sec-login", "act-submit"],
          },
        ],
        messages: [
          new HumanMessage(
            "@/login:Sections:Login-Form:Actions:handleSubmit:Action-Steps:1-hook_call replace this step with auth signInWithEmail",
          ),
        ],
      }),
      {},
    );

    expect(capturedPrompt).toContain("USER-REFERENCED TARGET ENTITIES");
    expect(capturedPrompt).toContain('id="st-hook-1"');
    expect(capturedPrompt).toContain("REFERENCED WEBPAGE TARGET DETAILS");
    expect(capturedPrompt).toContain('actionId="act-submit"');
    expect(capturedPrompt).toContain("isSubmitting");
    expect(capturedPrompt).not.toContain("st-other");
    expect(capturedPrompt).not.toContain("act-other");
  });
});
