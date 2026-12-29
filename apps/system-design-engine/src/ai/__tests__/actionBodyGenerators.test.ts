import { AIMessage, AIMessageChunk, HumanMessage, type BaseMessage } from "@langchain/core/messages";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda, type Runnable } from "@langchain/core/runnables";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import {
  ALL_ACTION_BODY_GENERATORS,
  allTools,
  expandToolCallsWithActionGenerators,
  getActionBodyGenerator,
  toActionIntentTools,
} from "../tools";
import {
  sliceAuthAndWebAppContext,
  sliceGraphTopologyContext,
} from "../tools/action-generators/canvasSlice";
import { validateZoneHierarchy } from "../tools/gateway-and-auth/helpers";
import { createSpecialistSwarmNodes } from "../agent/nodes/specialists";
import { formatToolCallLog } from "../utils";

function makeBaseState(messages: Array<HumanMessage | AIMessage>): typeof GraphAnnotation.State {
  return {
    messages,
    projectId: "",
    convexUrl: "",
    token: "",
    viewportCenter: { x: 0, y: 0 },
    canvasStateContext: "",
    canvasSnapshot: null,
    canvasRevision: undefined,
    webPageSliceCache: {},
    requirements: DEFAULT_REQUIREMENTS,
    implementationPlan: DEFAULT_PLAN,
    phase: 1,
    priorPhasesContext: "",
    intent: "EDIT_SYSTEM",
    planDecision: "not_applicable",
    directCanvasEdit: true,
    directEditDomains: [],
    directEditPlan: [],
    referencedEntities: [],
    activeBuilder: "canvasAgent",
    specialistQueue: [],
    activeSpecialistTask: null,
    architectAction: "idle",
    architectDispatchCount: 0,
    completedSpecialistSteps: [],
    verifyRetries: 0,
    lastVerifyToolCallCount: 0,
    toolCallCount: 0,
    verificationResult: {
      passed: true,
      missingItems: [],
      canRetry: false,
      auditWarnings: [],
      summary: "",
    },
  };
}

function makeSemanticStubLlm(payloadByTool: Record<string, Record<string, unknown>>) {
  const invokeSpy = vi.fn(async () => new AIMessage({ content: "{}" }));
  const bindToolsSpy = vi.fn((boundTools: StructuredToolInterface[]) => {
    const firstTool = boundTools[0];
    const toolName = firstTool?.name ?? "";
    const matchingKey = Object.keys(payloadByTool).find((k) => toolName.includes(k));
    const args: Record<string, unknown> = (matchingKey ? payloadByTool[matchingKey] : undefined) ?? {};
    return {
      invoke: async () =>
        new AIMessage({
          content: "",
          tool_calls: [{ id: "gen_call_1", name: toolName, args }],
        }),
    };
  });

  const stub = {
    bindTools: bindToolsSpy,
    invoke: invokeSpy,
  };
  const parsedModel = z.custom<SupportedChatModel>().parse(stub);
  return { model: parsedModel, bindToolsSpy, invokeSpy };
}

describe("Action Body Generators", () => {
  it("registers a dedicated body generator for every single tool in allTools (no exceptions)", () => {
    const allNames = allTools.map((t) => t.name);
    const generatorNames = ALL_ACTION_BODY_GENERATORS.map((g) => g.toolName);

    expect(generatorNames.length).toBe(allNames.length);
    for (const name of allNames) {
      expect(getActionBodyGenerator(name)).toBeDefined();
    }
  });

  it("wraps allTools into lightweight action-intent tools preserving exact names and flat schemas", () => {
    const intentTools = toActionIntentTools(allTools);
    expect(intentTools.map((t) => t.name)).toEqual(allTools.map((t) => t.name));

    for (const intentTool of intentTools) {
      expect(intentTool.schema).toBeInstanceOf(z.ZodObject);
    }
  });

  it("expands intent-based upsert_service_endpoint calls using deterministic IDs + focused semantic payload", async () => {
    const { model, bindToolsSpy } = makeSemanticStubLlm({
      upsert_service_endpoint: {
        method: "POST",
        route: "/orders",
        summary: "Create a new order",
        requireAuth: true,
        requestBodyFields: [{ name: "amount", type: "number", required: true }],
        responseBodyFields: [{ name: "id", type: "string" }],
        pipelineSteps: [
          { name: "Verify Auth", type: "auth_verify" },
          { name: "Return 201", type: "return_response", statusCode: 201 },
        ],
      },
    });

    const gen = getActionBodyGenerator("upsert_service_endpoint");
    expect(gen).toBeDefined();

    const expanded = await gen!.generateFromRaw(
      {
        method: "POST",
        route: "/orders",
        intent: "Create an authenticated POST /orders endpoint",
      },
      {
        toolName: "upsert_service_endpoint",
        state: makeBaseState([new HumanMessage("Add POST /orders endpoint")]),
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes: [{ id: "svc_main", type: "service", data: { label: "API Server" } }],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );

    expect(bindToolsSpy).toHaveBeenCalledTimes(1);
    const parsed = z
      .object({
        serviceNodeId: z.string(),
        method: z.string(),
        route: z.string(),
        pipelineSteps: z.array(z.object({ type: z.string() })).min(2),
      })
      .parse(expanded);

    expect(parsed.serviceNodeId).toBe("svc_main");
    expect(parsed.method).toBe("POST");
    expect(parsed.route).toBe("/orders");
    expect(parsed.pipelineSteps[0]?.type).toBe("auth_verify");
  });

  it("expands intent-based upsert_web_page_section calls deterministically resolving webPageNodeId and sectionId", async () => {
    const { model } = makeSemanticStubLlm({
      upsert_web_page_section: {
        name: "Orders Table",
        stateObjects: [{ name: "orders", type: "Order[]", isArray: true }],
        actions: [
          {
            name: "loadOrders",
            event: "onMount",
            actionSteps: [{ type: "api_call", method: "GET", route: "/orders" }],
          },
        ],
        componentBindings: [{ component: "table", label: "Orders", stateName: "orders" }],
      },
    });

    const gen = getActionBodyGenerator("upsert_web_page_section");
    const expanded = await gen!.generateFromRaw(
      {
        name: "Orders Table",
        intent: "Fetch orders on mount and render an Orders table",
      },
      {
        toolName: "upsert_web_page_section",
        state: makeBaseState([new HumanMessage("Show orders table on dashboard")]),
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
            id: "page_dash",
            type: "webPage",
            data: {
              label: "Dashboard",
              route: "/dashboard",
              sections: [{ id: "sec_orders", name: "Orders Table" }],
            },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );

    const parsed = z
      .object({
        webPageNodeId: z.string(),
        sectionId: z.string(),
        name: z.string(),
        actions: z.array(z.object({ name: z.string() })),
      })
      .parse(expanded);

    expect(parsed.webPageNodeId).toBe("page_dash");
    expect(parsed.sectionId).toBe("sec_orders");
    expect(parsed.name).toBe("Orders Table");
    expect(parsed.actions[0]?.name).toBe("loadOrders");
  });

  it("does not reuse existing sectionId when creating a new section on a WebPage", async () => {
    const { model } = makeSemanticStubLlm({
      upsert_web_page_section: {
        name: "Test Section",
        actions: [
          {
            name: "testAction",
            event: "click",
            actionSteps: [{ type: "notification", notifyMessage: "Tested!" }],
          },
        ],
        componentBindings: [{ component: "button", label: "Test", actionName: "testAction" }],
      },
    });

    const gen = getActionBodyGenerator("upsert_web_page_section");
    const expanded = await gen!.generateFromRaw(
      {
        webPageNodeId: "page_demo",
        intent: "Create a new test section with a simple test action",
      },
      {
        toolName: "upsert_web_page_section",
        state: makeBaseState([new HumanMessage("new test section")]),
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
            id: "page_demo",
            type: "webPage",
            data: {
              label: "demo-page",
              route: "/demo-page",
              sections: [{ id: "sec_main", name: "Main Content" }],
            },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );

    const parsed = z
      .object({
        webPageNodeId: z.string(),
        sectionId: z.string().optional(),
        name: z.string(),
      })
      .parse(expanded);

    expect(parsed.webPageNodeId).toBe("page_demo");
    expect(parsed.sectionId).toBeUndefined();
    expect(parsed.name).toBe("Test Section");
  });

  it("passes complete direct tool calls through without calling the semantic LLM", async () => {
    const { model, bindToolsSpy } = makeSemanticStubLlm({});
    const directArgs = {
      sourceNodeId: "auth_1",
      targetNodeId: "webapp_1",
      sourceHandle: "auth-out",
      targetHandle: "auth-in",
    };

    const expanded = await expandToolCallsWithActionGenerators({
      toolCalls: [{ id: "tc_1", name: "connect_graph_nodes", args: directArgs }],
      state: makeBaseState([new HumanMessage("Wire auth to webApp")]),
      generatorLlm: model,
    });

    expect(bindToolsSpy).not.toHaveBeenCalled();
    expect(expanded[0]?.args).toEqual(directArgs);
  });

  it("formats empty and intent tool call logs cleanly without trailing arrows", () => {
    expect(formatToolCallLog("connect_graph_nodes", {})).toBe("Wiring nodes");
    expect(
      formatToolCallLog("connect_graph_nodes", { intent: "Wire auth to webApp" }),
    ).toBe("Wiring: Wire auth to webApp");
    expect(formatToolCallLog("addEdge", {})).toBe("Connecting nodes");
    expect(
      formatToolCallLog("upsert_service_endpoint", { intent: "Add POST /orders" }),
    ).toBe("Endpoint: Add POST /orders");
  });

  it("deterministically expands remove_web_page_action from subItem referencedEntities and prevents remove_graph_element from picking parent node", async () => {
    const { model, bindToolsSpy } = makeSemanticStubLlm({
      remove_graph_element: { nodeId: "page_demo" },
    });
    const state = {
      ...makeBaseState([new HumanMessage("delete the action @demo-page:Sections:Main-Content:Actions:demo-action")]),
      referencedEntities: [
        {
          kind: "subItem" as const,
          subKind: "sectionAction" as const,
          id: "act_demo",
          name: "demo-action",
          path: "demo-page > Main Content > Actions > demo-action",
          parentNodeId: "page_demo",
          parentNodeName: "demo-page",
          parentNodeType: "webPage",
          ancestorIds: ["sec_main"],
        },
      ],
    };

    const removeActionGen = getActionBodyGenerator("remove_web_page_action");
    const expandedActionRemove = await removeActionGen!.generateFromRaw(
      { intent: "delete demo-action" },
      {
        toolName: "remove_web_page_action",
        state,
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
            id: "page_demo",
            type: "webPage",
            data: { label: "demo-page", route: "/demo-page", sections: [{ id: "sec_main", name: "Main Content" }] },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );
    expect(bindToolsSpy).not.toHaveBeenCalled();
    expect(expandedActionRemove).toEqual({
      webPageNodeId: "page_demo",
      sectionId: "sec_main",
      actionId: "act_demo",
      actionName: "demo-action",
    });

    const removeElementGen = getActionBodyGenerator("remove_graph_element");
    const expandedElementRemove = await removeElementGen!.generateFromRaw(
      { intent: "delete demo-action" },
      {
        toolName: "remove_graph_element",
        state,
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
            id: "page_demo",
            type: "webPage",
            data: { label: "demo-page", route: "/demo-page" },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );
    expect(bindToolsSpy).not.toHaveBeenCalled();
    expect(expandedElementRemove).toEqual({});
  });

  it("deterministically expands rename_web_page_action from subItem referencedEntities", async () => {
    const { model, bindToolsSpy } = makeSemanticStubLlm({});
    const state = {
      ...makeBaseState([
        new HumanMessage(
          "bro rename the action name to send message @ai-conversation-interface:Sections:Main-Content:Actions:invokeConversationApi",
        ),
      ]),
      referencedEntities: [
        {
          kind: "subItem" as const,
          subKind: "sectionAction" as const,
          id: "act_invoke",
          name: "invokeConversationApi",
          path: "ai-conversation-interface > Main Content > Actions > invokeConversationApi",
          parentNodeId: "page_conv",
          parentNodeName: "ai-conversation-interface",
          parentNodeType: "webPage",
          ancestorIds: ["sec_main"],
        },
      ],
    };

    const renameActionGen = getActionBodyGenerator("rename_web_page_action");
    const expanded = await renameActionGen!.generateFromRaw(
      { newActionName: "send message" },
      {
        toolName: "rename_web_page_action",
        state,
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
            id: "page_conv",
            type: "webPage",
            data: {
              label: "ai-conversation-interface",
              route: "/ai-conversation-interface",
              sections: [{ id: "sec_main", name: "Main Content" }],
            },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );
    expect(bindToolsSpy).not.toHaveBeenCalled();
    expect(expanded).toEqual({
      webPageNodeId: "page_conv",
      sectionId: "sec_main",
      actionId: "act_invoke",
      actionName: "invokeConversationApi",
      newActionName: "send message",
    });
  });

  it("strips 'Page'/'-page' and '-endpoint'/'-route' in action generators unless explicitly requested", async () => {
    const { model } = makeSemanticStubLlm({
      upsert_web_page: {
        label: "Chat Page",
        route: "/chat-page",
        zoneId: "public",
        accessType: "public",
      },
      upsert_service_endpoint: {
        method: "POST",
        route: "/chat-endpoint",
        pipelineSteps: [{ name: "Return", type: "return_response", statusCode: 200 }],
      },
    });

    const pageGen = getActionBodyGenerator("upsert_web_page")!;
    const expandedImplicitPage = await pageGen.generateFromRaw(
      { intent: "add a web page /chat" },
      {
        toolName: "upsert_web_page",
        state: makeBaseState([new HumanMessage("add a web page /chat")]),
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes: [{ id: "app_1", type: "webApp", data: { label: "App" } }],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );
    expect(expandedImplicitPage).toMatchObject({
      label: "/chat",
      route: "/chat",
    });

    const expandedExplicitPage = await pageGen.generateFromRaw(
      { intent: "add a web page /chat-page" },
      {
        toolName: "upsert_web_page",
        state: makeBaseState([new HumanMessage("add a web page /chat-page")]),
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes: [{ id: "app_1", type: "webApp", data: { label: "App" } }],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );
    expect(expandedExplicitPage).toMatchObject({
      route: "/chat-page",
    });

    const epGen = getActionBodyGenerator("upsert_service_endpoint")!;
    const expandedEp = await epGen.generateFromRaw(
      { intent: "add a chat endpoint" },
      {
        toolName: "upsert_service_endpoint",
        state: makeBaseState([new HumanMessage("add a chat endpoint")]),
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes: [{ id: "svc_1", type: "service", data: { label: "API" } }],
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );
    expect(expandedEp).toMatchObject({
      method: "POST",
      route: "/chat",
    });
  });

  it("exposes webApp.zones[].handleId as source and webPage page-in as target in topology context and connect_web_page_to_zone", async () => {
    const nodes = [
      {
        id: "webapp-480f4162-f60c-44cf-a223-931243e5bb19",
        type: "webApp",
        data: {
          label: "My WebApp",
          zones: [
            {
              id: "zone-1796837806139",
              name: "Private Area",
              handleId: "zone-1796837806139-in",
              accessType: "protected",
            },
          ],
        },
      },
      {
        id: "b3bda8a7-03e0-4b96-a2c7-22d13076afed",
        type: "webPage",
        data: {
          label: "/dashboard",
          route: "/dashboard",
        },
      },
    ];

    const topology = sliceGraphTopologyContext(nodes, [], [], []);
    expect(topology).toContain('sourceNodeId=webapp-480f4162-f60c-44cf-a223-931243e5bb19 sourceHandle="zone-1796837806139-in"');
    expect(topology).toContain('targetHandle="page-in"');
    expect(topology).toContain('route="/dashboard"');

    const { model } = makeSemanticStubLlm({
      connect_web_page_to_zone: {
        webPageNodeId: "b3bda8a7-03e0-4b96-a2c7-22d13076afed",
        zone: "zone-1796837806139-in",
      },
    });
    const gen = getActionBodyGenerator("connect_web_page_to_zone")!;
    const expanded = await gen.generateFromRaw(
      { intent: "connect /dashboard to Private Area zone" },
      {
        toolName: "connect_web_page_to_zone",
        state: makeBaseState([new HumanMessage("connect /dashboard to Private Area zone")]),
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes,
        edges: [],
        endpoints: [],
        events: [],
        llm: model,
      },
    );
    expect(expanded).toEqual({
      webPageNodeId: "b3bda8a7-03e0-4b96-a2c7-22d13076afed",
      zone: "zone-1796837806139-in",
      webAppNodeId: "webapp-480f4162-f60c-44cf-a223-931243e5bb19",
    });
  });

  it("normalizes missing parentId='auth' in WebApp zone generators and includes parentId in sliceAuthAndWebAppContext", async () => {
    const emptySnap = {
      rawNodes: [],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const { model: badZoneModel } = makeSemanticStubLlm({
      upsert_web_app: {
        label: "WebApp WhatsApp",
        zones: [
          { id: "public", name: "Public", accessType: "public" },
          { id: "private", name: "Private", parentId: "auth", accessType: "protected" },
          { id: "chat", name: "Chat", parentId: "auth", accessType: "protected" },
        ],
      },
      design_web_app_and_pages: {
        appName: "WebApp WhatsApp",
        securityPosture: "hybrid",
        zones: [
          { id: "public", name: "Public", accessType: "public" },
          { id: "private", name: "Private", parentId: "auth", accessType: "protected" },
          { id: "chat", name: "Chat", parentId: "auth", accessType: "protected" },
        ],
        pages: [{ route: "/chat", label: "/chat", accessType: "private", zoneId: "chat" }],
      },
      manage_web_app_zone: {
        zoneId: "chat",
        name: "Chat",
        parentId: "auth",
        accessType: "protected",
      },
    });

    const upsertGen = getActionBodyGenerator("upsert_web_app")!;
    const upsertOut = (await upsertGen.generateFromRaw(
      { label: "WebApp WhatsApp" },
      {
        toolName: "upsert_web_app",
        state: makeBaseState([new HumanMessage("Create WhatsApp webApp")]),
        snapshot: emptySnap,
        nodes: [],
        edges: [],
        endpoints: [],
        events: [],
        llm: badZoneModel,
      },
    )) as { zones: Array<{ id: string; parentId?: string; accessType?: string }> };

    expect(validateZoneHierarchy(upsertOut.zones)).toBeNull();
    expect(upsertOut.zones.find((z) => z.id === "private")?.parentId).toBeUndefined();
    expect(upsertOut.zones.find((z) => z.id === "chat")?.parentId).toBe("private");

    const designGen = getActionBodyGenerator("design_web_app_and_pages")!;
    const designOut = (await designGen.generateFromRaw(
      { appName: "WebApp WhatsApp" },
      {
        toolName: "design_web_app_and_pages",
        state: makeBaseState([new HumanMessage("Create WhatsApp webApp")]),
        snapshot: emptySnap,
        nodes: [],
        edges: [],
        endpoints: [],
        events: [],
        llm: badZoneModel,
      },
    )) as { zones: Array<{ id: string; parentId?: string; accessType?: string }> };

    expect(validateZoneHierarchy(designOut.zones)).toBeNull();
    expect(designOut.zones.find((z) => z.id === "private")?.parentId).toBeUndefined();
    expect(designOut.zones.find((z) => z.id === "chat")?.parentId).toBe("private");

    const existingWebApp = {
      id: "webapp_1",
      type: "webApp",
      data: {
        label: "WebApp WhatsApp",
        zones: [
          { id: "public", name: "Public", handleId: "public-in", accessType: "public" },
          { id: "private", name: "Private", handleId: "private-in", accessType: "protected" },
          {
            id: "billing",
            name: "Billing",
            parentId: "private",
            handleId: "billing-in",
            accessType: "protected",
          },
        ],
      },
    };
    expect(sliceAuthAndWebAppContext([existingWebApp])).toContain('parentId="private"');

    const manageGen = getActionBodyGenerator("manage_web_app_zone")!;
    const manageOut = (await manageGen.generateFromRaw(
      { webAppNodeId: "webapp_1", zoneId: "chat", name: "Chat" },
      {
        toolName: "manage_web_app_zone",
        state: makeBaseState([new HumanMessage("Add chat zone under auth")]),
        snapshot: emptySnap,
        nodes: [existingWebApp],
        edges: [],
        endpoints: [],
        events: [],
        llm: badZoneModel,
      },
    )) as { parentId?: string };
    expect(manageOut.parentId).toBe("private");

    // Explicit { id: "auth" } parent zone still preserves parentId="auth"
    const { model: explicitAuthModel } = makeSemanticStubLlm({
      upsert_web_app: {
        label: "Auth Root App",
        zones: [
          { id: "public", name: "Public", accessType: "public" },
          { id: "auth", name: "Auth", accessType: "protected" },
          { id: "auth-subscribed", name: "Subscribed", parentId: "auth", accessType: "protected" },
        ],
      },
    });
    const explicitOut = (await upsertGen.generateFromRaw(
      { label: "Auth Root App" },
      {
        toolName: "upsert_web_app",
        state: makeBaseState([new HumanMessage("Create app with explicit auth zone")]),
        snapshot: emptySnap,
        nodes: [],
        edges: [],
        endpoints: [],
        events: [],
        llm: explicitAuthModel,
      },
    )) as { zones: Array<{ id: string; parentId?: string }> };
    expect(validateZoneHierarchy(explicitOut.zones)).toBeNull();
    expect(explicitOut.zones.find((z) => z.id === "auth-subscribed")?.parentId).toBe("auth");
  });

  it("trims redundant schema dump and oversized non-webApp canvas lines from webAppAgent context", async () => {
    let capturedSystemPrompt = "";
    const stubModel = z.custom<SupportedChatModel>().parse({
      bindTools: () => ({
        invoke: async (msgs: Array<{ content?: unknown }>) => {
          capturedSystemPrompt = String(msgs[0]?.content ?? "");
          return new AIMessage({
            content: "",
            tool_calls: [{ id: "tc_1", name: "upsert_web_app", args: { label: "WhatsApp" } }],
          });
        },
      }),
      invoke: async () => new AIMessage({ content: "done" }),
    });

    const { webAppAgent } = createSpecialistSwarmNodes(stubModel, stubModel);
    const largeIrrelevantCanvas = [
      "- auth auth_1 (BetterAuth)",
      "- webApp webapp_1 (WhatsApp)",
      ...Array.from({ length: 80 }, (_, i) => `- entity tbl_${i} columns=[id, col_${i}, payload_${i}]`),
    ].join("\n");
    const longPlan = `## Feature 1: Chat\n${"Backend details. ".repeat(150)}`;

    await webAppAgent(
      {
        ...makeBaseState([new HumanMessage("Update WebApp WhatsApp")]),
        canvasStateContext: largeIrrelevantCanvas,
        implementationPlan: { content: longPlan, status: "approved" },
        activeSpecialistTask: {
          specialist: "webApp",
          instruction: "Update WebApp WhatsApp zones",
        },
      },
      {},
    );

    expect(capturedSystemPrompt).not.toContain("OWNED NODE DATA SCHEMAS");
    expect(capturedSystemPrompt).toContain("auth_1");
    expect(capturedSystemPrompt).toContain("webapp_1");
    expect(capturedSystemPrompt).not.toContain("entity tbl_79");
    expect(capturedSystemPrompt).toContain("[truncated for webApp scope]");
  });

  it("expands incomplete mutate_studio_node insert calls, upsert_studio_tree append_children, upsert_web_page_action steps without type, and blocks page self-loops", async () => {
    const mutateGen = getActionBodyGenerator("mutate_studio_node")!;
    const studioTreeGen = getActionBodyGenerator("upsert_studio_tree")!;
    const upsertActionGen = getActionBodyGenerator("upsert_web_page_action")!;
    const connectGen = getActionBodyGenerator("connect_graph_nodes")!;

    // mutate_studio_node must require operation-specific payload
    expect(
      mutateGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        operation: "insert",
        parentFrameId: "sec-frame-sec-1",
      }),
    ).toBe(false);
    expect(
      mutateGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        operation: "insert",
        parentFrameId: "sec-frame-sec-1",
        node: { name: "EmailInput", nodeType: "component", componentType: "input" },
      }),
    ).toBe(true);
    expect(
      mutateGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        operation: "reorder",
        parentFrameId: "sec-frame-sec-1",
        orderedChildIds: ["n1", "n2"],
      }),
    ).toBe(true);
    expect(
      mutateGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        operation: "reorder",
        parentFrameId: "sec-frame-sec-1",
      }),
    ).toBe(false);

    // upsert_studio_tree append_children must require non-empty children[]
    expect(
      studioTreeGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        mode: "append_children",
        rootFrame: { name: "Root", nodeType: "frame", children: [] },
      }),
    ).toBe(false);
    expect(
      studioTreeGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        mode: "append_children",
        rootFrame: {
          name: "Root",
          nodeType: "frame",
          children: [{ name: "EmailInput", nodeType: "component", componentType: "input" }],
        },
      }),
    ).toBe(true);

    // upsert_web_page_action must require explicit type on every actionStep
    expect(
      upsertActionGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        name: "submitLogin",
        event: "submit",
        actionSteps: [{ authOperation: "signInWithEmail" }],
      }),
    ).toBe(false);
    expect(
      upsertActionGen.hasRequiredStructure({
        webPageNodeId: "page-1",
        name: "submitLogin",
        event: "submit",
        actionSteps: [{ type: "auth", authOperation: "signInWithEmail" }],
      }),
    ).toBe(true);

    // connect_graph_nodes must reject self-loops so generator/guard intercepts them
    expect(
      connectGen.hasRequiredStructure({
        sourceNodeId: "page-1",
        targetNodeId: "page-1",
        sourceHandle: "events-act-1",
        targetHandle: "page-in",
      }),
    ).toBe(false);
    expect(
      connectGen.hasRequiredStructure({
        sourceNodeId: "webapp-1",
        targetNodeId: "page-1",
        sourceHandle: "public-in",
        targetHandle: "page-in",
      }),
    ).toBe(true);

    // Also verify upsert_web_page_action normalizes actionSteps aliases & inferred types
    const { upsertWebPageActionTool } = await import(
      "../tools/gateway-and-auth/web-page/upsertWebPageActionTool"
    );
    const parsed = upsertWebPageActionTool.schema.safeParse({
      webPageNodeId: "page-1",
      name: "submitLogin",
      event: "submit",
      actionSteps: [{ authOperation: "signInWithEmail" }],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.actionSteps?.[0]?.type).toBe("auth");
    }

    // Verify bounded non-recursive Studio generator schemas have no `$ref` pointers
    const { toJsonSchema } = await import("@langchain/core/utils/json_schema");
    let capturedMutateSchema: unknown;
    let capturedTreeSchema: unknown;
    class FakeStudioToolModel extends BaseChatModel {
      constructor() {
        super({});
      }
      _llmType(): string {
        return "mock-action-body";
      }
      async _generate(
        _messages: BaseMessage[],
        _options: this["ParsedCallOptions"],
        _runManager?: CallbackManagerForLLMRun,
      ): Promise<ChatResult> {
        return { generations: [{ text: "{}", message: new AIMessageChunk("{}") }] };
      }
      bindTools(
        tools: BindToolsInput[],
      ): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
        const firstTool = tools[0];
        const toolName =
          firstTool && typeof firstTool === "object" && "name" in firstTool
            ? String(firstTool.name ?? "")
            : "";
        const toolSchema =
          firstTool && typeof firstTool === "object" && "schema" in firstTool
            ? (firstTool as StructuredToolInterface).schema
            : undefined;
        return RunnableLambda.from(async () => {
          if (toolName.includes("mutate_studio_node") && toolSchema) {
            capturedMutateSchema = toJsonSchema(toolSchema);
            return new AIMessageChunk({
              content: "",
              tool_calls: [
                {
                  id: "tc_m",
                  name: toolName,
                  args: {
                    operation: "insert",
                    parentFrameId: "sec-frame-sec-1",
                    node: {
                      name: "EmailInput",
                      nodeType: "component",
                      componentType: "input",
                      placeholder: "Email",
                    },
                  },
                },
              ],
            });
          }
          if (toolSchema) {
            capturedTreeSchema = toJsonSchema(toolSchema);
          }
          return new AIMessageChunk({
            content: "",
            tool_calls: [
              {
                id: "tc_t",
                name: toolName,
                args: {
                  mode: "append_children",
                  rootFrame: {
                    name: "Page Root",
                    nodeType: "frame",
                    children: [
                      {
                        name: "PasswordInput",
                        nodeType: "component",
                        componentType: "input",
                      },
                    ],
                  },
                },
              },
            ],
          });
        });
      }
    }
    const fakeLlm: SupportedChatModel = new FakeStudioToolModel();

    const expanded = await expandToolCallsWithActionGenerators({
      toolCalls: [
        {
          id: "1",
          name: "mutate_studio_node",
          args: {
            webPageNodeId: "page-1",
            operation: "insert",
            parentFrameId: "sec-frame-sec-1",
          },
        },
        {
          id: "2",
          name: "upsert_studio_tree",
          args: {
            webPageNodeId: "page-1",
            mode: "append_children",
            intent: "Add password input",
          },
        },
      ],
      state: makeBaseState([new HumanMessage("Add email and password input")]),
      generatorLlm: fakeLlm,
    });

    expect((expanded[0]?.args as { node?: { name?: string } }).node?.name).toBe("EmailInput");
    expect(
      ((expanded[1]?.args as { rootFrame?: { children?: unknown[] } }).rootFrame?.children ?? [])
        .length,
    ).toBe(1);
    expect(JSON.stringify(capturedMutateSchema)).not.toContain('"$ref"');
    expect(JSON.stringify(capturedTreeSchema)).not.toContain('"$ref"');
  });
});
