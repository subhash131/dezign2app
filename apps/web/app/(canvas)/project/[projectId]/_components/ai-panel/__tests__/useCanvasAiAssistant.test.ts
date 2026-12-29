import { describe, expect, it } from "vitest";
import { ARCHITECTURE_TOOL_NAMES, serializeBackendCanvasForAI } from "../serializeCanvasForAI";
import {
  AI_ERROR_MESSAGE_PREFIX,
  failChatSessionStream,
  isAssistantErrorMessage,
  startChatSessionStream,
  stopChatSessionStream,
} from "../chatSessionState";
import {
  hasNodeAddingTools,
  parseAssistantMessageSegments,
  upsertAgentTraceInContent,
} from "../aiMessageUtils";

describe("serializeBackendCanvasForAI", () => {
  it("serializes modern Cluster 1-5 ArchitectureView nodes, handles, and normalized endpoints", () => {
    const output = serializeBackendCanvasForAI(
      [
        {
          id: "webapp_1",
          type: "webApp",
          data: {
            label: "Portal",
            authMode: "better_auth",
            authNodeId: "auth_1",
            zones: [
              { id: "public", name: "Public", accessType: "public" },
              { id: "private", name: "Private", handleId: "private-in", accessType: "protected" },
            ],
          },
        },
        {
          id: "page_1",
          type: "webPage",
          data: {
            label: "Dashboard",
            compiledRoute: "/dashboard",
            zoneId: "private",
            isLayout: false,
            sections: [
              {
                id: "sec_1",
                name: "Orders",
                stateObjects: [{ id: "st_1", name: "orders", type: "Order[]" }],
                actions: [{ id: "act_1", name: "loadOrders", event: "onMount" }],
              },
            ],
          },
        },
        {
          id: "pay_1",
          type: "payments",
          data: { label: "Creem", provider: "creem" },
        },
        {
          id: "store_1",
          type: "state_store",
          data: {
            label: "Cart",
            storeName: "useCartStore",
            fields: [{ id: "f_1", name: "items", type: "string[]" }],
          },
        },
        {
          id: "svc_1",
          type: "service",
          data: { label: "Orders API" },
        },
        {
          id: "kafka_1",
          type: "kafka",
          data: {
            label: "Events",
            topics: [{ id: "t_1", name: "order.created" }],
          },
        },
      ],
      [
        {
          source: "webapp_1",
          target: "page_1",
          type: "connection",
          sourceHandle: "private-in",
          targetHandle: "page-in",
        },
      ],
      {
        endpoints: [
          {
            id: "ep_1",
            nodeId: "svc_1",
            type: "POST",
            name: "/api/orders",
          },
        ],
        events: [
          {
            id: "ev_1",
            nodeId: "svc_1",
            variant: "publish",
            name: "order.created",
          },
        ],
      },
    );

    expect(output).toContain(`handle="public-in"`);
    expect(output).toContain(`handle="private-in"`);
    expect(output).toContain(`in="section-state-in-sec_1-st_1"`);
    expect(output).toContain(`out="events-act_1"`);
    expect(output).toContain(`in="pageload-in-act_1"`);
    expect(output).toContain("injects-plugin-out");
    expect(output).toContain(`in="store-field-in-f_1", out="store-field-out-f_1"`);
    expect(output).toContain(`POST /api/orders id=ep_1 sourceHandle="endpoint-out-ep_1" targetHandle="endpoint-in-ep_1"`);
    expect(output).toContain(`in="topics:in:t_1", out="topics:out:t_1"`);
  });

  it("serializes auth node providers when stored as CanvasAuthNodeData object", () => {
    const output = serializeBackendCanvasForAI(
      [
        {
          id: "auth_1",
          type: "auth",
          data: {
            label: "Auth Service",
            providers: {
              emailPassword: { enabled: true },
              magicLink: true,
              passkey: false,
              oauth: [
                { provider: "google", enabled: true },
                { provider: "github", enabled: false },
              ],
            },
          },
        },
      ],
      [],
    );

    expect(output).toContain("providers=[emailPassword, magicLink, google]");
    expect(output).not.toContain("github");
  });
});

describe("aiMessageUtils", () => {
  it("groups consecutive tool-call markdown lines into structured tool blocks without altering prose", () => {
    const content = [
      "Building your architecture now.",
      "",
      "*🔧 Tool used: `upsert_auth_node`*Auth Server: BetterAuth",
      "*🔧 Tool used: `upsert_web_app`*WebApp: SaaS Portal",
      "*🔧 Tool used: `upsert_web_page`*WebPage: Dashboard (/dashboard)",
      "",
      "Ready! Let me know if you want to approve and proceed to stage 2.",
    ].join("\n");

    const segments = parseAssistantMessageSegments(content);
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({ kind: "text", content: "Building your architecture now." });
    expect(segments[1]).toEqual({
      kind: "tools",
      items: [
        { name: "upsert_auth_node", summary: "Auth Server: BetterAuth", category: "auth" },
        { name: "upsert_web_app", summary: "WebApp: SaaS Portal", category: "gateway" },
        { name: "upsert_web_page", summary: "WebPage: Dashboard (/dashboard)", category: "gateway" },
      ],
    });
    expect(segments[2]).toEqual({
      kind: "text",
      content: "Ready! Let me know if you want to approve and proceed to stage 2.",
    });

    // Consecutive tool calls separated by blank lines still group into one block and clean trailing colons
    const spacedTools = [
      "*🔧 Tool used: `upsert_database_and_entity`*Schema DB/Entity:",
      "",
      "*🔧 Tool used: `upsert_database_and_entity`*Schema DB/Entity: Core DB (users)",
      "",
      "*🔧 Tool used: `upsert_types_node`*Types: SharedTypes",
      "",
      "Stage 1 Summary",
    ].join("\n");
    const spacedSegments = parseAssistantMessageSegments(spacedTools);
    expect(spacedSegments).toEqual([
      {
        kind: "tools",
        items: [
          { name: "upsert_database_and_entity", summary: "Schema DB/Entity", category: "data" },
          { name: "upsert_database_and_entity", summary: "Schema DB/Entity: Core DB (users)", category: "data" },
          { name: "upsert_types_node", summary: "Types: SharedTypes", category: "state" },
        ],
      },
      { kind: "text", content: "Stage 1 Summary" },
    ]);
  });

  it("classifies upsert_langgraph_studio_graph as a ArchitectureView agent tool", () => {
    expect(ARCHITECTURE_TOOL_NAMES.has("upsert_langgraph_studio_graph")).toBe(true);
    const segments = parseAssistantMessageSegments(
      "*🔧 Tool used: `upsert_langgraph_studio_graph`*LangGraph Studio: lg_1",
    );
    expect(segments).toEqual([
      {
        kind: "tools",
        items: [
          {
            name: "upsert_langgraph_studio_graph",
            summary: "LangGraph Studio: lg_1",
            category: "agent",
          },
        ],
      },
    ]);
  });

  it("parses running and failed tool activity markers with error reasons", () => {
    const content = [
      "*⏳ Tool running: `inspect_canvas_graph`*inspect_canvas_graph",
      "*❌ Tool failed: `upsert_web_page_section`*Page Section: Check Service Health :: Received tool input did not match expected schema",
      "*🔧 Tool used: `upsert_service_endpoint`*Endpoint: GET /health",
    ].join("\n");

    const segments = parseAssistantMessageSegments(content);
    expect(segments).toEqual([
      {
        kind: "tools",
        items: [
          {
            name: "inspect_canvas_graph",
            summary: "inspect_canvas_graph",
            category: "inspect",
            status: "running",
          },
          {
            name: "upsert_web_page_section",
            summary: "Page Section: Check Service Health",
            category: "gateway",
            status: "error",
            error: "Received tool input did not match expected schema",
          },
          {
            name: "upsert_service_endpoint",
            summary: "Endpoint: GET /health",
            category: "service",
          },
        ],
      },
    ]);
  });

  it("finalizes pending running tool markers as failed when failChatSessionStream or stopChatSessionStream runs", () => {
    const initial = startChatSessionStream(undefined, {
      userMessage: "add a check health button",
      baselineConvexCount: 0,
    });
    const withRunningTool = {
      ...initial,
      streamingMessage: {
        ...initial.streamingMessage!,
        content: "*⏳ Tool running: `upsert_web_page_section`*Page Section: Health Check Button\n",
      },
    };

    const failed = failChatSessionStream(withRunningTool, "Sorry, error occurred");
    expect(failed.isLoading).toBe(false);
    expect(failed.transientMessages[0]?.content).toContain("*❌ Tool failed: `upsert_web_page_section`*");
    expect(failed.transientMessages[0]?.content).not.toContain("*⏳ Tool running:");
    expect(failed.transientMessages[1]?.content).toBe("Sorry, error occurred");

    const stopped = stopChatSessionStream(withRunningTool);
    expect(stopped.isLoading).toBe(false);
    expect(stopped.transientMessages[0]?.content).toContain("*❌ Tool failed: `upsert_web_page_section`*");
    expect(stopped.transientMessages[0]?.content).not.toContain("*⏳ Tool running:");
  });

  it("hasNodeAddingTools returns false for pure deletion/patch/wiring/inspect turns and true when node-creating tools succeed", () => {
    const deleteActionSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `patch_node_data`*Patched node demo-page\n\nVerified the live canvas.",
    );
    expect(hasNodeAddingTools(deleteActionSegments)).toBe(false);

    const removeElementSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `remove_graph_element`*Removed node\n",
    );
    expect(hasNodeAddingTools(removeElementSegments)).toBe(false);

    const inspectOnlySegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `inspect_canvas_graph`*\n",
    );
    expect(hasNodeAddingTools(inspectOnlySegments)).toBe(false);

    const addServiceSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `upsert_service`*Service: Orders\n",
    );
    expect(hasNodeAddingTools(addServiceSegments)).toBe(true);

    const removeActionSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `remove_web_page_action`*Remove Page Action: demo-action\n",
    );
    expect(removeActionSegments[0]).toEqual({
      kind: "tools",
      items: [
        {
          name: "remove_web_page_action",
          summary: "Remove Page Action: demo-action",
          category: "gateway",
        },
      ],
    });
    expect(hasNodeAddingTools(removeActionSegments)).toBe(false);
  });

  it("identifies assistant error messages for transient and persisted error states", () => {
    const started = startChatSessionStream(undefined, {
      userMessage: "Build auth",
      baselineConvexCount: 0,
    });
    const failed = failChatSessionStream(
      started,
      `${AI_ERROR_MESSAGE_PREFIX} Upstream timeout`,
    );

    expect(failed.transientMessages).toHaveLength(1);
    expect(failed.transientMessages[0]?.isError).toBe(true);
    expect(isAssistantErrorMessage(failed.transientMessages[0]!)).toBe(true);
    expect(
      isAssistantErrorMessage({
        role: "assistant",
        content: `${AI_ERROR_MESSAGE_PREFIX} Model rate limited`,
      }),
    ).toBe(true);
    expect(
      isAssistantErrorMessage({
        role: "assistant",
        content: "Created your service successfully.",
      }),
    ).toBe(false);
    expect(
      isAssistantErrorMessage({
        role: "user",
        content: `${AI_ERROR_MESSAGE_PREFIX} quoted by user`,
        isError: true,
      }),
    ).toBe(false);
  });

  it("encodes and parses AGENT_TRACE subagent steps with nested tool calls", () => {
    const updated = upsertAgentTraceInContent("Drafted schema.", [
      {
        id: "agent_1_architectOrchestrator",
        agent: "architectOrchestrator",
        label: "Canvas Architect",
        status: "done",
        isSubagent: false,
        summary: "Delegating to Database Specialist",
      },
      {
        id: "agent_2_databaseAgent",
        agent: "databaseAgent",
        label: "Database Specialist",
        status: "done",
        isSubagent: true,
        detail: "Create workspace and message PostgreSQL tables",
        summary: "Created 2 tables",
        tools: [
          {
            id: "call_1",
            name: "upsert_database_and_entity",
            summary: "PostgreSQL tables: workspaces, messages",
            status: "done",
          },
        ],
      },
    ]);

    const segments = parseAssistantMessageSegments(updated);
    expect(segments[0]).toEqual({
      kind: "trace",
      steps: [
        expect.objectContaining({
          id: "agent_1_architectOrchestrator",
          label: "Canvas Architect",
          status: "done",
        }),
        expect.objectContaining({
          id: "agent_2_databaseAgent",
          label: "Database Specialist",
          isSubagent: true,
          tools: [
            expect.objectContaining({
              name: "upsert_database_and_entity",
              status: "done",
            }),
          ],
        }),
      ],
    });
    expect(segments[1]).toEqual({ kind: "text", content: "Drafted schema." });
  });
});
