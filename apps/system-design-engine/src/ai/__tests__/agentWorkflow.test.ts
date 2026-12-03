import { describe, expect, it, vi } from "vitest";
import { AIMessage, AIMessageChunk, BaseMessage, HumanMessage } from "@langchain/core/messages";
import { ChatGroq } from "@langchain/groq";
import type { SupportedChatModel } from "../llmFactory";

vi.mock("../utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils")>();
  return {
    ...actual,
    getConvexClient: vi.fn(() => ({
      mutation: vi.fn(async () => null),
    })),
    fetchCanvasElements: vi.fn(async () => ({
      rawNodes: [],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    })),
  };
});

import { auditCanvasInvariants, createAgentNodes } from "../agent/agentNodes";
import { createRequirementsAndPlanNodes } from "../agent/requirementsAndPlanNodes";
import { invokeTextOnlyLLM, sanitizeMessages } from "../agent/utils";
import { routeAfterIntent } from "../agent/router";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../state";

function makeTestState(
  overrides: Partial<typeof GraphAnnotation.State>,
): typeof GraphAnnotation.State {
  return {
    messages: [],
    projectId: "proj_1",
    convexUrl: "https://mock.convex.cloud",
    token: "tok_test",
    viewportCenter: { x: 0, y: 0 },
    intent: "CHAT",
    canvasStateContext: "",
    phase: 1,
    priorPhasesContext: "",
    toolCallCount: 0,
    requirements: DEFAULT_REQUIREMENTS,
    implementationPlan: DEFAULT_PLAN,
    readyForRequirementsSync: false,
    planDecision: "not_applicable",
    ...overrides,
  };
}

function createStubChatModel(): SupportedChatModel {
  return new ChatGroq({ apiKey: "test-groq-key", model: "openai/gpt-oss-20b" });
}

function extractMessagesArray(input: unknown): BaseMessage[] {
  if (Array.isArray(input)) {
    return input.filter((item): item is BaseMessage => item instanceof BaseMessage);
  }
  return [];
}

describe("AI Architect workflow coordination (Phase 0 & Phase 1)", () => {
  it("routes terse/rude web app requests to capability discovery even if dummy specs exist", async () => {
    const invokedPrompts: string[] = [];
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      invokedPrompts.push(sys);
      if (sys.includes("Analyze the user's latest message")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "CREATE_SYSTEM",
            affectsRequirements: false,
            readyForRequirementsSync: true,
            planDecision: "not_applicable",
          }),
        });
      }
      return new AIMessageChunk({
        content:
          "1. Public/unsecured or Protected? 2. Public & private pages? 3. BetterAuth v1.6 options.",
      });
    });

    const agentNodes = createAgentNodes(mockLlm);
    const reqNodes = createRequirementsAndPlanNodes(mockLlm);

    // Simulate stale dummy fallback specs + vague/rude user messages
    const baseState = makeTestState({
      messages: [
        new HumanMessage("hey create a web app"),
        new HumanMessage("boss"),
        new HumanMessage("you are dumb"),
      ],
      requirements: {
        functional: ["Phase 1 architecture defined via approved design specification"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "", status: "none" },
    });

    const intentUpdate = await agentNodes.intentIdentifier(baseState, {});
    expect(intentUpdate.readyForRequirementsSync).toBe(false);
    expect(intentUpdate.requirements?.status).toBe("pending");

    const mergedState = { ...baseState, ...intentUpdate };
    expect(routeAfterIntent(mergedState)).toBe("requirementsAgent");

    const reqRes = await reqNodes.requirementsAgent(mergedState, {});
    expect(reqRes.messages).toHaveLength(1);
    expect(String(reqRes.messages[0]?.content)).toContain("<!-- DISCOVERY_CARD -->");
    const interviewPrompt = invokedPrompts[1] ?? "";
    expect(interviewPrompt).toContain("Public / Unsecured");
    expect(interviewPrompt).toContain("BetterAuth (v1.6)");
    expect(interviewPrompt).toContain("Global RBAC");
    expect(interviewPrompt).toContain("Organizations");

    // Submitting Confirmed Design Input from the editable card routes to syncRequirements -> planAgent
    const confirmUpdate = await agentNodes.intentIdentifier(
      makeTestState({
        ...mergedState,
        messages: [
          new HumanMessage("Confirmed Design Input:\nSecurity: Protected\nPages:\n- / | Home | public"),
        ],
        requirements: {
          functional: [],
          nonFunctional: [],
          assumptions: [],
          status: "confirmed",
        },
      }),
      {},
    );
    expect(confirmUpdate.readyForRequirementsSync).toBe(true);
    expect(confirmUpdate.requirements?.status).toBe("pending");
    expect(routeAfterIntent({ ...mergedState, ...confirmUpdate })).toBe("syncRequirements");
  });

  it("closes reflectAgent cleanly without tool-calling directives when tool limit is reached", async () => {
    let capturedSystemPrompt = "";
    let capturedMessages: BaseMessage[] = [];
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => {
      throw new Error("bindTools should not be called when allowMoreToolCalls is false");
    });
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedSystemPrompt = String(msgs[0]?.content ?? "");
      capturedMessages = msgs;
      return new AIMessageChunk({
        content: "Built WebApp and pages cleanly. Ready for your review.",
      });
    });

    const agentNodes = createAgentNodes(mockLlm);
    const threeToolTurns = [
      new HumanMessage("Build app"),
      new AIMessage({ content: "", tool_calls: [{ id: "1", name: "t1", args: {} }] }),
      new AIMessage({ content: "", tool_calls: [{ id: "2", name: "t2", args: {} }] }),
      new AIMessage({ content: "", tool_calls: [{ id: "3", name: "t3", args: {} }] }),
    ];

    const res = await agentNodes.reflectAgent(
      makeTestState({
        messages: threeToolTurns,
        implementationPlan: { content: "Plan", status: "schema_approved" },
      }),
      {},
    );

    expect(res.messages).toHaveLength(1);
    expect(capturedSystemPrompt).toContain("Reply with plain markdown text only.");
    expect(capturedSystemPrompt).not.toContain("CRITICAL: Execute real tool calls");
    expect(
      capturedMessages.some(
        (m) => "tool_calls" in m && Array.isArray(m.tool_calls) && m.tool_calls.length > 0,
      ),
    ).toBe(false);
    expect(res.implementationPlan?.status).toBe("nodes_built");
  });

  it("audits dangling zone redirect routes and protected pages wired to public zones", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "app_1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WebApp",
            zones: [
              { id: "public", handleId: "public-in", accessType: "public" },
              {
                id: "private",
                handleId: "private-in",
                accessType: "protected",
                rule: { redirects: { unauthenticated: "/login" } },
              },
            ],
          },
        },
        {
          nodeId: "page_dash",
          type: "webPage",
          position: { x: 200, y: 0 },
          data: {
            label: "Dashboard",
            route: "/dashboard",
            accessType: "private",
            requireAuth: true,
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "e_bad",
          source: "app_1",
          target: "page_dash",
          type: "connection",
          sourceHandle: "public-in",
          targetHandle: "page-in",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(warnings.some((w) => w.includes('redirects to "/login"'))).toBe(true);
    expect(warnings.some((w) => w.includes('wired to public zone "public"'))).toBe(true);
  });

  it("strips tool log noise and recovers from 400 Tool choice is none errors via invokeTextOnlyLLM", async () => {
    const cleaned = sanitizeMessages([
      new HumanMessage("create a web app"),
      new AIMessage(
        "*🔧 Tool used: `upsert_web_app`* created\nSorry, I encountered an error while designing the architecture: API request failed (500): Internal Server Error: 400 Tool choice is none, but model called a tool\nHere is what I need next.",
      ),
    ]);
    expect(String(cleaned[1]?.content)).toBe("Here is what I need next.");

    const fallbackLlm = createStubChatModel();
    const boundInvokeSpy = vi.spyOn(fallbackLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: "",
        tool_calls: [{ id: "call_1", name: "deliver_response", args: { content: "Recovered response" } }],
      }),
    );

    const primaryLlm = createStubChatModel();
    vi.spyOn(primaryLlm, "invoke").mockRejectedValue(
      new Error("400 Tool choice is none, but model called a tool"),
    );
    vi.spyOn(primaryLlm, "bindTools").mockImplementation(() => fallbackLlm);

    const result = await invokeTextOnlyLLM(primaryLlm, [new HumanMessage("hi")]);
    expect(String(result.content)).toBe("Recovered response");
    expect(boundInvokeSpy).toHaveBeenCalledTimes(1);
  });

  it("audits BetterAuth RBAC, organization.enabled, and SchemaView tableMappings alignment", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "auth_1",
          type: "auth",
          position: { x: 0, y: 0 },
          data: {
            label: "BetterAuth",
            rbac: { roles: [] },
            organization: { enabled: false },
            tableMappings: {},
          },
        },
        {
          nodeId: "app_1",
          type: "webApp",
          position: { x: 300, y: 0 },
          data: {
            label: "Portal",
            authNodeId: "auth_1",
            zones: [
              { id: "public", handleId: "public-in", accessType: "public" },
              { id: "roles", handleId: "roles-in", accessType: "protected" },
              { id: "org", handleId: "org-in", accessType: "protected" },
            ],
          },
        },
        {
          nodeId: "page_admin",
          type: "webPage",
          position: { x: 600, y: 0 },
          data: { label: "Admin", route: "/admin", accessType: "role-gated", requireAuth: true },
        },
        {
          nodeId: "page_org",
          type: "webPage",
          position: { x: 600, y: 120 },
          data: { label: "Org", route: "/org", accessType: "org-gated", requireAuth: true },
        },
      ],
      rawEdges: [
        { edgeId: "e1", source: "auth_1", target: "app_1", type: "identity-connection", sourceHandle: "auth-out", targetHandle: "auth-in" },
        { edgeId: "e2", source: "app_1", target: "page_admin", type: "connection", sourceHandle: "roles-in", targetHandle: "page-in" },
        { edgeId: "e3", source: "app_1", target: "page_org", type: "connection", sourceHandle: "org-in", targetHandle: "page-in" },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(warnings.some((w) => w.includes("rbac.roles"))).toBe(true);
    expect(warnings.some((w) => w.includes("organization.enabled"))).toBe(true);
    expect(warnings.some((w) => w.includes("tableMappings.userEntityId"))).toBe(true);
  });

  it("forces fresh chat build requests to editable Discovery Card even when prior chat left confirmed specs & proposed plan", async () => {
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      if (sys.includes("Analyze the user's latest message")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "CREATE_SYSTEM",
            affectsRequirements: false,
            readyForRequirementsSync: true,
            planDecision: "not_applicable",
          }),
        });
      }
      return new AIMessageChunk({
        content: "1. Public or Protected? 2. Pages? 3. BetterAuth v1.6 options.",
      });
    });

    const agentNodes = createAgentNodes(mockLlm);
    const reqNodes = createRequirementsAndPlanNodes(mockLlm);

    const freshChatState = makeTestState({
      messages: [new HumanMessage("help me build a simple chat app")],
      requirements: {
        functional: ["[Page /tasks | Tasks | private] Manage tasks"],
        nonFunctional: ["BetterAuth email/password"],
        assumptions: ["MVP scale"],
        status: "confirmed",
      },
      implementationPlan: {
        content: "## Previous Proposed Plan",
        status: "proposed",
      },
    });

    const intentUpdate = await agentNodes.intentIdentifier(freshChatState, {});
    expect(intentUpdate.readyForRequirementsSync).toBe(false);
    expect(intentUpdate.requirements?.status).toBe("pending");
    expect(intentUpdate.requirements?.functional).toEqual([]);
    expect(intentUpdate.implementationPlan?.status).toBe("none");

    const mergedState = { ...freshChatState, ...intentUpdate };
    expect(routeAfterIntent(mergedState)).toBe("requirementsAgent");

    const reqRes = await reqNodes.requirementsAgent(mergedState, {});
    expect(String(reqRes.messages[0]?.content)).toContain("<!-- DISCOVERY_CARD -->");
  });
});
