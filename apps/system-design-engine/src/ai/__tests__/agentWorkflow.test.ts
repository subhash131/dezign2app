import { describe, expect, it, vi } from "vitest";
import { AIMessage, AIMessageChunk, BaseMessage, HumanMessage, isAIMessage, ToolMessage } from "@langchain/core/messages";
import { ChatOpenAICompletions } from "@langchain/openai";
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
    fetchTargetedCanvasElements: vi.fn(async () => ({
      rawNodes: [],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    })),
  };
});

import {
  auditCanvasInvariants,
  canonicalizeRequirementsPayload,
  createAgentNodes,
  createRequirementsAndPlanNodes,
  filterAuditWarningsForDirectEdit,
} from "../agent/nodes";
import {
  analyzeWebPageAdditionConversation,
  analyzeZoneLayoutAdditionConversation,
  buildWebPageClarificationPrompt,
  buildZoneLayoutClarificationPrompt,
  isAddWebPageRequest,
  isAddZoneLayoutRequest,
} from "../agent/webpageClarification";
import {
  analyzeDirectComponentConflict,
  analyzeDirectComponentConflictWithAI,
  buildComponentConflictClarificationPrompt,
  isComponentClarificationFollowUp,
  isTransformerDetailsQuestion,
} from "../agent/componentClarification";
import {
  buildArchitecturePlanPrompt,
  buildChatAssistantPrompt,
  buildIntentIdentifierPrompt,
  buildVerificationPrompt,
  hasLiveCanvasState,
} from "../prompts";
import {
  convexUpsertNode,
  extractEditedLangGraphNodeId,
  fetchCanvasElements,
  formatCanvasState,
  formatToolCallLog,
} from "../utils";
import {
  analyzeErrorFixRequest,
  isErrorFixClarificationFollowUp,
} from "../agent/errorFixClarification";
import {
  upsertEndpointPipelineStepsTool,
  upsertServiceEndpointTool,
} from "../tools/services";
import {
  extractRequestedPageRoutes,
  getEffectiveUserRequestText,
} from "../agent/nodes/verify";
import {
  isCanvasErrorFixRequest,
  isDirectCanvasComponentEditRequest,
} from "../agent/nodes/intent";
import {
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sanitizeMessages,
  sliceCurrentTurnMessages,
} from "../agent/utils";
import { allTools } from "../tools";
import {
  afterTools,
  routeAfterIntent,
  routeAfterVerify,
  shouldContinue,
  shouldContinueClientState,
  shouldContinueFrontend,
  shouldContinueReflect,
} from "../agent/router";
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
    referencedEntities: [],
    phase: 1,
    planMode: true,
    priorPhasesContext: "",
    toolCallCount: 0,
    requirements: DEFAULT_REQUIREMENTS,
    implementationPlan: DEFAULT_PLAN,
    readyForRequirementsSync: false,
    planDecision: "not_applicable",
    directCanvasEdit: false,
    askBeforeSpecOrPlanEdit: false,
    activeBuilder: "",
    specialistQueue: [],
    activeSpecialistTask: null,
    architectAction: "idle",
    architectDispatchCount: 0,
    completedSpecialistSteps: [],
    frontendToolTurns: 0,
    backendToolTurns: 0,
    clientStateToolTurns: 0,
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

function createStubChatModel(): ChatOpenAICompletions {
  return new ChatOpenAICompletions({
    apiKey: "test-api-key",
    model: "test-model",
    configuration: { baseURL: "https://example.invalid/v1" },
  });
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
    expect(interviewPrompt).toContain("scale of the project");
    expect(interviewPrompt).toContain("functionality of each page");
    expect(interviewPrompt).toContain("BetterAuth (v1.6)");
    expect(interviewPrompt).toContain("Global RBAC");
    expect(interviewPrompt).toContain("Organizations");
    expect(interviewPrompt).toContain("<!-- DISCOVERY_DRAFT -->");
    expect(interviewPrompt).toContain("<!-- /DISCOVERY_DRAFT -->");
    expect(interviewPrompt).toContain("STRICT ROUTE CONSISTENCY");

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
    expect((res as { implementationPlan?: { status: string } }).implementationPlan).toBeUndefined();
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
              { id: "public", name: "Public", handleId: "public-in", accessType: "public" },
              {
                id: "private",
                name: "Private",
                handleId: "private-in",
                accessType: "protected",
                rule: {
                  id: "rule_priv",
                  scope: "zone",
                  conditions: { kind: "leaf", condition: { type: "auth", op: "signedIn" } },
                  redirects: { "no-auth": "/login", default: "/login" },
                },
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
            accessType: "private" as const,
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
              { id: "public", name: "Public", handleId: "public-in", accessType: "public" },
              { id: "roles", name: "Roles", handleId: "roles-in", accessType: "protected" },
              { id: "org", name: "Org", handleId: "org-in", accessType: "protected" },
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

  it("asks the user via chatAgent before pulling up Discovery Card when specs are already configured, until explicitly asked to edit", async () => {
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
    expect(intentUpdate.askBeforeSpecOrPlanEdit).toBe(true);
    expect(intentUpdate.requirements).toBeUndefined();
    expect(intentUpdate.implementationPlan).toBeUndefined();

    const mergedState = { ...freshChatState, ...intentUpdate };
    expect(routeAfterIntent(mergedState)).toBe("chatAgent");

    // When the user explicitly asks to edit/reset specs, Discovery Card opens as requested
    const explicitEditState = makeTestState({
      ...freshChatState,
      messages: [new HumanMessage("edit the specs to add chat")],
    });
    const explicitUpdate = await agentNodes.intentIdentifier(explicitEditState, {});
    expect(explicitUpdate.askBeforeSpecOrPlanEdit).toBe(false);
    expect(explicitUpdate.requirements?.status).toBe("pending");

    const explicitMerged = { ...explicitEditState, ...explicitUpdate };
    expect(routeAfterIntent(explicitMerged)).toBe("requirementsAgent");

    const reqRes = await reqNodes.requirementsAgent(explicitMerged, {});
    expect(String(reqRes.messages[0]?.content)).toContain("<!-- DISCOVERY_CARD -->");
  });

  it("emits DESIGN_SPEC_CARD marker from planAgent and routes edited/approved design specs to canvasAgent", async () => {
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      if (sys.includes("Analyze the user's latest message")) {
        // Simulate LLM mistakenly returning CHAT + affectsRequirements: true on a long spec submission
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "CHAT",
            affectsRequirements: true,
            readyForRequirementsSync: false,
            planDecision: "not_applicable",
          }),
        });
      }
      return new AIMessageChunk({
        content:
          "## Architecture\n- Monolith (Next.js + Express)\n\n## SchemaView\n- PostgreSQL: users, tasks",
      });
    });

    const agentNodes = createAgentNodes(mockLlm);
    const reqNodes = createRequirementsAndPlanNodes(mockLlm);

    // 1. planAgent emits <!-- DESIGN_SPEC_CARD --> in message while keeping implementationPlan.content clean
    const planRes = await reqNodes.planAgent(
      makeTestState({
        messages: [new HumanMessage("Confirmed Design Input:\nSecurity: Public")],
        requirements: {
          functional: ["[Page / | Home | public] Landing"],
          nonFunctional: [],
          assumptions: [],
          status: "confirmed",
        },
      }),
      {},
    );
    expect(String(planRes.messages[0]?.content)).toContain("<!-- DESIGN_SPEC_CARD -->");
    expect(planRes.implementationPlan?.status).toBe("proposed");
    expect(planRes.implementationPlan?.content).not.toContain("<!-- DESIGN_SPEC_CARD -->");

    // 2. Submitting an edited design spec containing words like "delete" / "change" approves and routes to approvePlan
    const editedSpecState = makeTestState({
      messages: [
        new AIMessage("<!-- DESIGN_SPEC_CARD -->\n## Architecture\n- Monolith"),
        new HumanMessage(
          "Confirmed Design Spec:\n## Architecture\n- Monolith\n## Services\n- DELETE /api/tasks/:id\n- POST /api/change-password",
        ),
      ],
      requirements: {
        functional: ["Phase 1 architecture defined via approved design specification"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: {
        content: "## Architecture\n- Monolith",
        status: "proposed",
      },
    });
    const confirmUpdate = await agentNodes.intentIdentifier(editedSpecState, {});
    expect(confirmUpdate.planDecision).toBe("approve");
    expect(confirmUpdate.implementationPlan?.content).toContain("DELETE /api/tasks/:id");
    expect(routeAfterIntent({ ...editedSpecState, ...confirmUpdate })).toBe("approvePlan");

    // 3. Stage 1 execution command after UI persisted status: "approved" with dummy specs does NOT reset to Discovery
    const stage1ExecState = makeTestState({
      messages: [
        new AIMessage("<!-- CONFIRMED_DESIGN_SPEC -->\n## Architecture\n- Monolith"),
        new HumanMessage(
          "Approve design and execute Stage 1: build SchemaView databases, entity tables, Redis structures, and shared Types nodes.",
        ),
      ],
      requirements: {
        functional: ["Phase 1 architecture defined via approved design specification"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: {
        content: "## Architecture\n- Monolith",
        status: "approved",
      },
    });
    const stage1Update = await agentNodes.intentIdentifier(stage1ExecState, {});
    expect(stage1Update.requirements).toBeUndefined();
    expect(stage1Update.implementationPlan).toBeUndefined();
    expect(routeAfterIntent({ ...stage1ExecState, ...stage1Update })).toBe("schemaBuilder");

    // 4. reflectAgent hands off via shouldContinueReflect -> verifyAgent, which emits <!-- STAGE_APPROVAL_CARD --> at schema_built, and "Revise current stage:" routes back to schemaBuilder
    const reflectRes = await agentNodes.reflectAgent(
      makeTestState({
        messages: [
          new HumanMessage("Approve design and execute Stage 1"),
          new AIMessage({ content: "", tool_calls: [{ id: "1", name: "t1", args: {} }] }),
          new AIMessage({ content: "", tool_calls: [{ id: "2", name: "t2", args: {} }] }),
          new AIMessage({ content: "", tool_calls: [{ id: "3", name: "t3", args: {} }] }),
        ],
        implementationPlan: { content: "Plan", status: "approved" },
      }),
      {},
    );
    expect((reflectRes as { implementationPlan?: { status: string } }).implementationPlan).toBeUndefined();
    expect(
      shouldContinueReflect(
        makeTestState({
          messages: reflectRes.messages,
        }),
      ),
    ).toBe("verifyAgent");

    const verifyPassLlm = createStubChatModel();
    vi.spyOn(verifyPassLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          passed: true,
          missingItems: [],
          summary: "SchemaView tables verified against Stage 1.",
        }),
      }),
    );
    const verifyPassNodes = createAgentNodes(verifyPassLlm);
    const verifyRes = await verifyPassNodes.verifyAgent(
      makeTestState({
        messages: [new HumanMessage("Approve design and execute Stage 1")],
        implementationPlan: { content: "Plan", status: "approved" },
      }),
      {},
    );
    expect(verifyRes.implementationPlan?.status).toBe("schema_built");
    expect(verifyRes.verificationResult.passed).toBe(true);
    expect(String(verifyRes.messages[0]?.content)).toContain("<!-- STAGE_APPROVAL_CARD -->");
    expect(routeAfterVerify(makeTestState(verifyRes))).toBe("__end__");

    const reviseStageState = makeTestState({
      messages: [
        new AIMessage("<!-- STAGE_APPROVAL_CARD -->\nSchemaView built."),
        new HumanMessage("Revise current stage:\nAdd created_at index to tasks table"),
      ],
      requirements: {
        functional: ["[Page / | Home | public] Landing"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: {
        content: "## SchemaView\n- PostgreSQL",
        status: "schema_built",
      },
    });
    const reviseStageUpdate = await agentNodes.intentIdentifier(reviseStageState, {});
    expect(reviseStageUpdate.planDecision).toBe("revise");
    expect(routeAfterIntent({ ...reviseStageState, ...reviseStageUpdate })).toBe("schemaBuilder");

    // 5. Stage 2 (schema_approved) chains frontendAuthBuilder -> backendBuilder -> reflectAgent
    const stage2State = makeTestState({
      intent: "EDIT_SYSTEM",
      requirements: {
        functional: ["[Page / | Home | public] Landing"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: {
        content: "## GraphView",
        status: "schema_approved",
      },
    });
    expect(routeAfterIntent(stage2State)).toBe("frontendAuthBuilder");
    expect(
      shouldContinueFrontend({
        ...stage2State,
        messages: [new AIMessage({ content: "", tool_calls: [{ id: "1", name: "configure_auth", args: {} }] })],
      }),
    ).toBe("tools");
    expect(
      shouldContinueFrontend({
        ...stage2State,
        messages: [new AIMessage("Cluster 1 already built")],
      }),
    ).toBe("backendBuilder");
    expect(afterTools({ ...stage2State, activeBuilder: "frontendAuthBuilder" })).toBe("backendBuilder");
    expect(afterTools({ ...stage2State, activeBuilder: "backendBuilder" })).toBe("clientStateBuilder");
    expect(afterTools({ ...stage2State, activeBuilder: "clientStateBuilder" })).toBe("clientStateBuilder");
    expect(
      shouldContinueClientState({
        ...stage2State,
        activeBuilder: "clientStateBuilder",
        messages: [new AIMessage("Client state & sections done")],
      }),
    ).toBe("reflectAgent");
    expect(
      routeAfterIntent({
        ...stage2State,
        implementationPlan: { content: "## GraphView", status: "nodes_approved" },
      }),
    ).toBe("wiringBuilder");
  });

  it("verifyAgent compares user request vs canvas implementation and loops back on gaps until retries exhaust", async () => {
    const failingLlm = createStubChatModel();
    vi.spyOn(failingLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          passed: false,
          missingItems: ["Missing WebPage /billing requested by user"],
          summary: "The /billing page requested by the user is not on the canvas.",
        }),
      }),
    );

    const nodes = createAgentNodes(failingLlm);

    // First failure -> canRetry = true, does not advance status, routes back to canvasAgent
    const firstFail = await nodes.verifyAgent(
      makeTestState({
        messages: [new HumanMessage("Add a /billing page with Stripe checkout")],
        implementationPlan: { content: "## GraphView", status: "schema_approved" },
        verifyRetries: 0,
      }),
      {},
    );
    expect(firstFail.verificationResult.passed).toBe(false);
    expect(firstFail.verificationResult.canRetry).toBe(true);
    expect(firstFail.verifyRetries).toBe(1);
    expect(firstFail.messages).toHaveLength(0);
    expect((firstFail as { implementationPlan?: unknown }).implementationPlan).toBeUndefined();
    expect(
      routeAfterVerify(
        makeTestState({
          implementationPlan: { content: "## GraphView", status: "schema_approved" },
          verificationResult: firstFail.verificationResult,
          verifyRetries: 1,
        }),
      ),
    ).toBe("canvasAgent");

    // Exhausted retries -> canRetry = false, emits gap report, does not advance status, ends
    const exhaustedFail = await nodes.verifyAgent(
      makeTestState({
        messages: [new HumanMessage("Add a /billing page with Stripe checkout")],
        implementationPlan: { content: "## GraphView", status: "schema_approved" },
        verifyRetries: 2,
      }),
      {},
    );
    expect(exhaustedFail.verificationResult.passed).toBe(false);
    expect(exhaustedFail.verificationResult.canRetry).toBe(false);
    expect((exhaustedFail as { implementationPlan?: unknown }).implementationPlan).toBeUndefined();
    expect(String(exhaustedFail.messages[0]?.content)).toContain("Missing WebPage /billing requested by user");
    expect(String(exhaustedFail.messages[0]?.content)).not.toContain("<!-- STAGE_APPROVAL_CARD -->");
    expect(
      routeAfterVerify(
        makeTestState({
          implementationPlan: { content: "## GraphView", status: "schema_approved" },
          verificationResult: exhaustedFail.verificationResult,
          verifyRetries: 2,
        }),
      ),
    ).toBe("__end__");
  });

  it("audits ServiceNodes masquerading as WebApps and WebPages missing a WebApp node", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "service_bad",
          type: "service",
          position: { x: 0, y: 0 },
          data: {
            label: "webApp",
            description: "Next.js v16 web application with public and private zones",
            techStack: "nextjs",
            techVersion: "16.x",
            port: "3000",
          },
        },
        {
          nodeId: "service_ok",
          type: "service",
          position: { x: 0, y: 200 },
          data: {
            label: "Orders API",
            description: "Backend API endpoints for orders",
            techStack: "nextjs",
            techVersion: "16.x",
            port: "3001",
          },
        },
        {
          nodeId: "page_home",
          type: "webPage",
          position: { x: 300, y: 0 },
          data: { label: "Home", route: "/" },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(warnings.some((w) => w.includes('Service node "service_bad"') && w.includes("misconfigured WebApp"))).toBe(true);
    expect(warnings.some((w) => w.includes("service_ok"))).toBe(false);
    expect(warnings.some((w) => w.includes("no `webApp` node"))).toBe(true);
  });

  it("includes canonical BetterAuth/Creem tables and explicit per-table index rules in design spec prompt and canvas formatter", () => {
    const prompt = buildArchitecturePlanPrompt({
      activePhase: 1,
      req: {
        functional: ["[Page /channels | Channels | org-gated: owner, admin, member] Chat"],
        nonFunctional: ["BetterAuth v1.6 with twoFactor and organizations", "Creem subscriptions"],
        assumptions: [],
        status: "confirmed",
      },
      priorPlan: DEFAULT_PLAN,
      isRevision: false,
    });

    for (const table of [
      "`user`",
      "`session`",
      "`account`",
      "`verification`",
      "`organization`",
      "`member`",
      "`invitation`",
      "`jwks`",
      "`twoFactor`",
      "`subscription`",
      "`webhook_event`",
    ]) {
      expect(prompt).toContain(table);
    }
    expect(prompt).toContain("| Indexes:");
    expect(prompt).toContain("idx_account_provider_account");
    expect(prompt).toContain("idx_member_org_user");
    expect(prompt).toContain("NO implementation code");
    expect(prompt).toContain("WebPageNode");
    expect(prompt).toContain("pipelineSteps");

    const formatted = formatCanvasState({
      nodes: [
        {
          nodeId: "ent_1",
          type: "entity",
          position: { x: 0, y: 0 },
          data: {
            label: "member",
            tableName: "member",
            databaseId: "db_1",
            dbType: "relational",
            columns: [
              { name: "id", type: "UUID", isPrimaryKey: true },
              { name: "organizationId", type: "UUID", isForeignKey: true, references: { table: "organization", column: "id" } },
              { name: "userId", type: "UUID", isForeignKey: true, references: { table: "user", column: "id" } },
            ],
            indexes: [
              { name: "idx_member_org_user", columns: "organizationId, userId", isUnique: true },
            ],
          },
        },
      ],
    });
    expect(formatted).toContain("FK->organization.id");
    expect(formatted).toContain("FK->user.id");
    expect(formatted).toContain("indexes=[idx_member_org_user(organizationId, userId,unique)]");
  });

  it("preserves confirmed requirements and routes to planAgent when proposing design plan from confirmed requirements (even in a fresh chat)", async () => {
    const confirmedRequirements = {
      functional: [
        "[Page / | Landing | public] Product overview and CTA",
        "[Page /channels | Channels | private] Real-time messaging and voice channels",
      ],
      nonFunctional: [
        "Scale: ~1k DAU (MVP), Realtime Updates (<1s)",
        "Security: Protected / Hybrid (BetterAuth v1.6, middleware)",
      ],
      assumptions: ["Email/Password auth"],
      status: "confirmed" as const,
    };

    const freshPrompt = buildIntentIdentifierPrompt({
      hasPriorAssistantTurns: false,
      existing: confirmedRequirements,
      plan: DEFAULT_PLAN,
      conversationContext:
        "HUMAN: Propose the complete architecture design plan from our confirmed requirements.",
    });
    expect(freshPrompt).toContain("Requirements are already confirmed");
    expect(freshPrompt).toContain('"affectsRequirements": false');

    const capturedPlanSystemPrompts: string[] = [];
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      if (sys.includes("Analyze the user's latest message")) {
        // Even if the LLM mistakenly returns affectsRequirements: true, deterministic guard must protect confirmed specs
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "CREATE_SYSTEM",
            affectsRequirements: true,
            readyForRequirementsSync: false,
            planDecision: "not_applicable",
          }),
        });
      }
      capturedPlanSystemPrompts.push(sys);
      return new AIMessageChunk({
        content: "## Architecture\n- Monolith (Next.js + Express)",
      });
    });

    const agentNodes = createAgentNodes(mockLlm);
    const reqNodes = createRequirementsAndPlanNodes(mockLlm);

    // 1. Fresh chat "Generate Design Plan" trigger from Chat/Design view
    const freshChatTriggerState = makeTestState({
      messages: [
        new HumanMessage(
          "Propose the complete architecture design plan from our confirmed requirements.",
        ),
      ],
      requirements: confirmedRequirements,
      implementationPlan: { content: "", status: "none" },
    });
    const freshTriggerUpdate = await agentNodes.intentIdentifier(freshChatTriggerState, {});
    expect(freshTriggerUpdate.requirements).toBeUndefined();
    expect(freshTriggerUpdate.readyForRequirementsSync).toBe(false);
    const freshTriggerMerged = { ...freshChatTriggerState, ...freshTriggerUpdate };
    expect(routeAfterIntent(freshTriggerMerged)).toBe("planAgent");

    const planRes = await reqNodes.planAgent(freshTriggerMerged, {});
    expect(String(planRes.messages[0]?.content)).toContain("<!-- DESIGN_SPEC_CARD -->");
    expect(capturedPlanSystemPrompts[0]).toContain("[Page /channels | Channels | private]");

    // 2. Fresh chat "Confirm & Generate Design" trigger from 1. Specs tab
    const confirmSpecsTriggerState = makeTestState({
      messages: [
        new HumanMessage(
          "Requirements are confirmed. Propose the complete system architecture design in 2. Design (Databases & Schemas, Auth/Organizations & Billing, WebApp & WebPages, Backend Services, Caching, Storage, Brokers, AI Agents) scaled to the Non-Functional scale targets.\n\nPhase 1 Functionalities:\n- [Page /channels | Channels | private] Real-time messaging",
        ),
      ],
      requirements: confirmedRequirements,
      implementationPlan: { content: "", status: "none" },
    });
    const confirmSpecsUpdate = await agentNodes.intentIdentifier(confirmSpecsTriggerState, {});
    expect(confirmSpecsUpdate.requirements).toBeUndefined();
    expect(confirmSpecsUpdate.readyForRequirementsSync).toBe(false);
    expect(routeAfterIntent({ ...confirmSpecsTriggerState, ...confirmSpecsUpdate })).toBe(
      "planAgent",
    );

    // 3. Existing chat with prior assistant turns
    const existingChatTriggerState = makeTestState({
      messages: [
        new AIMessage("Let me know when your requirements are ready."),
        new HumanMessage(
          "Propose the complete architecture design plan from our confirmed requirements.",
        ),
      ],
      requirements: confirmedRequirements,
      implementationPlan: { content: "", status: "none" },
    });
    const existingTriggerUpdate = await agentNodes.intentIdentifier(
      existingChatTriggerState,
      {},
    );
    expect(existingTriggerUpdate.requirements).toBeUndefined();
    expect(routeAfterIntent({ ...existingChatTriggerState, ...existingTriggerUpdate })).toBe(
      "planAgent",
    );

    // 4. Natural-language "Generate design plan" in a fresh chat when requirements are confirmed & plan is none
    const naturalTriggerState = makeTestState({
      messages: [new HumanMessage("Generate the design plan")],
      requirements: confirmedRequirements,
      implementationPlan: { content: "", status: "none" },
    });
    const naturalUpdate = await agentNodes.intentIdentifier(naturalTriggerState, {});
    expect(naturalUpdate.requirements).toBeUndefined();
    expect(routeAfterIntent({ ...naturalTriggerState, ...naturalUpdate })).toBe("planAgent");

    // 5. Draft specs (status: "pending") in a fresh chat are preserved rather than wiped to []
    const draftSpecsState = makeTestState({
      messages: [new HumanMessage("add voice channels")],
      requirements: {
        ...confirmedRequirements,
        status: "pending",
      },
      implementationPlan: { content: "", status: "none" },
    });
    const draftUpdate = await agentNodes.intentIdentifier(draftSpecsState, {});
    expect(draftUpdate.requirements?.functional).toEqual(confirmedRequirements.functional);
    expect(draftUpdate.requirements?.nonFunctional).toEqual(
      confirmedRequirements.nonFunctional,
    );
  });

  it("recovers automatically in schemaBuilder when Groq returns 400 Failed to parse tool call arguments as JSON", async () => {
    let attempts = 0;
    const capturedPrompts: string[] = [];
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      attempts += 1;
      const msgs = extractMessagesArray(input);
      capturedPrompts.push(msgs.map((m) => String(m.content)).join("\n---\n"));
      if (attempts <= 2) {
        throw new Error("400 Failed to parse tool call arguments as JSON");
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_ok",
            name: "upsert_database_and_entity",
            args: { dbEngine: "postgres", entities: [{ label: "user", columns: [] }] },
          },
        ],
      });
    });

    const agentNodes = createAgentNodes(mockLlm);
    const res = await agentNodes.schemaBuilder(
      makeTestState({
        messages: [new HumanMessage("Approve design and execute Stage 1")],
        implementationPlan: { content: "## SchemaView\n- user", status: "approved" },
      }),
      {},
    );

    expect(attempts).toBe(3);
    expect(capturedPrompts[1]).toContain("IMPORTANT RECOVERY");
    expect(capturedPrompts[2]).toContain("IMPORTANT RECOVERY");
    expect(res.activeBuilder).toBe("schemaBuilder");
    expect(res.messages).toHaveLength(1);
    const firstMsg = res.messages[0] as AIMessage;
    expect(firstMsg.tool_calls?.[0]?.name).toBe("upsert_database_and_entity");
  });

  it("enforces full requirement-to-table/endpoint traceability in plan and verification prompts", () => {
    const planPrompt = buildArchitecturePlanPrompt({
      activePhase: 1,
      req: {
        functional: [
          "[Page /feed | Feed | private] View followed posts, like and comment on posts",
          "[Page /projects | Projects | org-gated: owner, admin] Create and archive team projects",
        ],
        nonFunctional: ["Protected / Hybrid", "BetterAuth: Email/Password", "Organizations / Multi-Tenant"],
        assumptions: [],
        status: "confirmed",
      },
      priorPlan: DEFAULT_PLAN,
      isRevision: false,
    });

    expect(planPrompt).toContain("REQUIREMENTS-TO-DESIGN TRACEABILITY");
    expect(planPrompt).toContain("PostgreSQL — App Tables");
    expect(planPrompt).not.toContain("2-4 representative");

    const stage1Verify = buildVerificationPrompt({
      latestUserMessage: "Execute Stage 1",
      functionalRequirements: ["[Page /projects | Projects | private] Create and archive projects"],
      nonFunctionalRequirements: ["Protected / Hybrid"],
      assumptions: [],
      planStatus: "approved",
      approvedPlanContent: "## SchemaView",
      currentCanvasState: "",
      recentToolOutput: "",
      auditWarnings: [],
    });
    expect(stage1Verify).toContain("Fail if only auth/billing tables were created");

    const stage2Verify = buildVerificationPrompt({
      latestUserMessage: "Execute Stage 2",
      functionalRequirements: ["[Page /projects | Projects | private] Create and archive projects"],
      nonFunctionalRequirements: ["Protected / Hybrid"],
      assumptions: [],
      planStatus: "schema_approved",
      approvedPlanContent: "## GraphView",
      currentCanvasState: "",
      recentToolOutput: "",
      auditWarnings: [],
    });
    expect(stage2Verify).toContain("sections` with `actions`");
    expect(stage2Verify).toContain("not just `/health`");
  });

  it("chains frontendAuthBuilder -> backendBuilder -> clientStateBuilder [Types/StateStores -> WebPage Sections] without starving reflectAgent", async () => {
    // 1. frontendAuthBuilder transitions to backendBuilder once WebApp/Pages are created
    const afterWebAppCreate = afterTools(
      makeTestState({
        activeBuilder: "frontendAuthBuilder",
        frontendToolTurns: 1,
        messages: [
          new HumanMessage("Execute Stage 2"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "c1", name: "design_web_app_and_pages", args: {} }],
          }),
          new ToolMessage({ content: '{"ok":true}', tool_call_id: "c1" }),
        ],
      }),
    );
    expect(afterWebAppCreate).toBe("backendBuilder");

    // 2. backendBuilder loops across upsert_service -> upsert_service_endpoint -> upsert_db_ref, then transitions to clientStateBuilder
    const afterServiceCreate = afterTools(
      makeTestState({
        activeBuilder: "backendBuilder",
        backendToolTurns: 1,
        messages: [
          new HumanMessage("Execute Stage 2"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "b1", name: "upsert_service", args: {} }],
          }),
          new ToolMessage({ content: '{"ok":true}', tool_call_id: "b1" }),
        ],
      }),
    );
    expect(afterServiceCreate).toBe("backendBuilder");

    const afterEndpointsCreate = afterTools(
      makeTestState({
        activeBuilder: "backendBuilder",
        backendToolTurns: 2,
        messages: [
          new HumanMessage("Execute Stage 2"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "b2", name: "upsert_service_endpoint", args: {} }],
          }),
          new ToolMessage({ content: '{"ok":true}', tool_call_id: "b2" }),
        ],
      }),
    );
    expect(afterEndpointsCreate).toBe("backendBuilder");

    const afterRefsCreate = afterTools(
      makeTestState({
        activeBuilder: "backendBuilder",
        backendToolTurns: 3,
        messages: [
          new HumanMessage("Execute Stage 2"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "b3", name: "upsert_db_ref", args: {} }],
          }),
          new ToolMessage({ content: '{"ok":true}', tool_call_id: "b3" }),
        ],
      }),
    );
    expect(afterRefsCreate).toBe("clientStateBuilder");

    // 3. clientStateBuilder runs Pass 0 (Types & StateStores) then Pass 1 (WebPage Sections), then reflects
    const afterClientStatePass0 = afterTools(
      makeTestState({
        activeBuilder: "clientStateBuilder",
        clientStateToolTurns: 1,
        messages: [
          new HumanMessage("Execute Stage 2"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "cs1", name: "upsert_state_store", args: {} }],
          }),
          new ToolMessage({ content: '{"ok":true}', tool_call_id: "cs1" }),
        ],
      }),
    );
    expect(afterClientStatePass0).toBe("clientStateBuilder");

    const afterClientSectionsPass1 = afterTools(
      makeTestState({
        activeBuilder: "clientStateBuilder",
        clientStateToolTurns: 2,
        messages: [
          new HumanMessage("Execute Stage 2"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "cs2", name: "upsert_web_page_section", args: {} }],
          }),
          new ToolMessage({ content: '{"ok":true}', tool_call_id: "cs2" }),
        ],
      }),
    );
    expect(afterClientSectionsPass1).toBe("reflectAgent");

    // Verify clientStateBuilder Pass 0 binds upsert_types_node + upsert_state_store before upsert_web_page_section
    const passPrompts: string[] = [];
    const passToolNames: string[][] = [];
    const clientPassLlm = createStubChatModel();
    vi.spyOn(clientPassLlm, "bindTools").mockImplementation((tools) => {
      passToolNames.push((tools as Array<{ name: string }>).map((t) => t.name));
      return clientPassLlm;
    });
    vi.spyOn(clientPassLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      passPrompts.push(String(msgs[0]?.content ?? ""));
      return new AIMessageChunk({ content: "Done." });
    });
    const clientNodes = createAgentNodes(clientPassLlm);
    await clientNodes.clientStateBuilder(
      makeTestState({
        implementationPlan: { content: "## GraphView", status: "schema_approved" },
        clientStateToolTurns: 0,
      }),
      {},
    );
    expect(passToolNames[0]).toContain("upsert_types_node");
    expect(passToolNames[0]).toContain("upsert_state_store");
    expect(passToolNames[0]).not.toContain("upsert_web_page_section");
    expect(passPrompts[0]).toContain("CLIENT STATE & TYPES GUIDE");

    await clientNodes.clientStateBuilder(
      makeTestState({
        implementationPlan: { content: "## GraphView", status: "schema_approved" },
        clientStateToolTurns: 1,
      }),
      {},
    );
    expect(passToolNames[1]).toContain("upsert_web_page_section");
    expect(passPrompts[1]).toContain("WebPage & Layout Sections, Rendering & Actions");

    // 3. reflectAgent still gets tool-calling turns even after frontendToolTurns + backendToolTurns >= 3
    let bindToolsCalled = false;
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => {
      bindToolsCalled = true;
      return mockLlm;
    });
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({ content: "All Stage 2 nodes and sections verified." }),
    );

    const agentNodes = createAgentNodes(mockLlm);
    await agentNodes.reflectAgent(
      makeTestState({
        frontendToolTurns: 2,
        backendToolTurns: 2,
        implementationPlan: { content: "Plan", status: "schema_approved" },
        messages: [
          new HumanMessage("Execute Stage 2"),
          new AIMessage({ content: "", tool_calls: [{ id: "f1", name: "design_web_app_and_pages", args: {} }] }),
          new AIMessage({ content: "", tool_calls: [{ id: "f2", name: "upsert_web_page_section", args: {} }] }),
          new AIMessage({ content: "", tool_calls: [{ id: "b1", name: "upsert_service", args: {} }] }),
          new AIMessage({ content: "", tool_calls: [{ id: "b2", name: "upsert_service_endpoint", args: {} }] }),
        ],
      }),
      {},
    );
    expect(bindToolsCalled).toBe(true);
  });

  it("deterministically pre-provisions BetterAuth SchemaView tables in Stage 1 schemaBuilder before LLM domain table calls", async () => {
    const upsertedNodes: Array<{ nodeId: string; type: string; data: Record<string, unknown> }> = [];
    const mockUtils = await import("../utils");
    vi.spyOn(mockUtils, "convexUpsertNode").mockImplementation(
      async (_convex, _projectId, nodeId, type, _pos, data) => {
        upsertedNodes.push({ nodeId, type, data });
      },
    );
    vi.spyOn(mockUtils, "convexUpsertEdge").mockImplementation(async () => { });

    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_domain",
            name: "upsert_database_and_entity",
            args: { dbEngine: "postgres", entities: [{ label: "projects", columns: [] }] },
          },
        ],
      }),
    );

    const agentNodes = createAgentNodes(mockLlm);
    await agentNodes.schemaBuilder(
      makeTestState({
        messages: [new HumanMessage("Approve design and execute Stage 1")],
        requirements: {
          functional: ["[Page /projects | Projects | org-gated: owner] Manage projects"],
          nonFunctional: ["Protected / Hybrid", "BetterAuth: Email/Password", "Organizations / Multi-Tenant"],
          assumptions: [],
          status: "confirmed",
        },
        implementationPlan: { content: "## SchemaView\n- projects", status: "approved" },
      }),
      {},
    );

    const entityTables = upsertedNodes
      .filter((n) => n.type === "entity")
      .map((n) => String(n.data.tableName || n.data.label));
    expect(entityTables).toEqual(
      expect.arrayContaining(["user", "session", "account", "verification", "organization", "member", "invitation"]),
    );
    void convexUpsertNode;
  });

  it("includes canonical LangGraph checkpointer schema config in design prompt, planAgent output, and Stage 1 schemaBuilder", async () => {
    const prompt = buildArchitecturePlanPrompt({
      activePhase: 1,
      req: {
        functional: ["[Page /chat | AI Chat | private] Chat with AI Agent powered by LangGraph"],
        nonFunctional: ["Protected / Hybrid", "AI Agent: LangGraph (postgres)"],
        assumptions: [],
        status: "confirmed",
      },
      priorPlan: DEFAULT_PLAN,
      isRevision: false,
    });

    for (const table of [
      "`checkpoints`",
      "`checkpoint_blobs`",
      "`checkpoint_writes`",
      "`checkpoint_migrations`",
      "`langgraph_checkpoints`",
    ]) {
      expect(prompt).toContain(table);
    }

    const upsertedNodes: Array<{ nodeId: string; type: string; data: Record<string, unknown> }> = [];
    const mockUtils = await import("../utils");
    vi.spyOn(mockUtils, "convexUpsertNode").mockImplementation(
      async (_convex, _projectId, nodeId, type, _pos, data) => {
        upsertedNodes.push({ nodeId, type, data });
      },
    );
    vi.spyOn(mockUtils, "convexUpsertEdge").mockImplementation(async () => { });

    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: [
          "## Architecture",
          "- **Pattern**: Agentic monolith",
          "",
          "## SchemaView (Data Storage & Auth Tables)",
          "### PostgreSQL — App Tables",
          "- `conversations` (id PK, userId FK->user.id, title) | Indexes: idx_conversations_userId(userId)",
          "",
          "## LangGraphStudioView",
          "- Agent Graph (`SupportAgent`), checkpointer: `postgres`",
        ].join("\n"),
      }),
    );

    const reqNodes = createRequirementsAndPlanNodes(mockLlm);
    const planRes = await reqNodes.planAgent(
      makeTestState({
        messages: [new HumanMessage("Propose the architecture design plan")],
        requirements: {
          functional: ["[Page /chat | AI Chat | private] Chat with AI Agent"],
          nonFunctional: ["Protected / Hybrid", "AI Agent: LangGraph (postgres)"],
          assumptions: [],
          status: "confirmed",
        },
      }),
      {},
    );
    expect(planRes.implementationPlan?.content).toContain("### PostgreSQL — LangGraph Checkpointer Tables");
    expect(planRes.implementationPlan?.content).toContain("- **`checkpoints`** [langgraph]");
    expect(planRes.implementationPlan?.content).toContain("- **`checkpoint_migrations`** [langgraph]");

    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_domain",
            name: "upsert_database_and_entity",
            args: { dbEngine: "postgres", entities: [{ label: "conversations", columns: [] }] },
          },
        ],
      }),
    );

    const agentNodes = createAgentNodes(mockLlm);
    await agentNodes.schemaBuilder(
      makeTestState({
        messages: [new HumanMessage("Execute Stage 1")],
        requirements: {
          functional: ["[Page /chat | AI Chat | private] Chat with AI Agent"],
          nonFunctional: ["Protected / Hybrid", "AI Agent: LangGraph (postgres)"],
          assumptions: [],
          status: "confirmed",
        },
        implementationPlan: {
          content: planRes.implementationPlan?.content || "",
          status: "approved",
        },
      }),
      {},
    );

    const entityTables = upsertedNodes
      .filter((n) => n.type === "entity")
      .map((n) => String(n.data.tableName || n.data.label));
    expect(entityTables).toEqual(
      expect.arrayContaining([
        "checkpoints",
        "checkpoint_blobs",
        "checkpoint_writes",
        "checkpoint_migrations",
      ]),
    );
  });

  it("incorporates existing live canvas nodes into intent, requirements discovery/sync, and Phase 1 design planning", async () => {
    expect(hasLiveCanvasState("")).toBe(false);
    expect(hasLiveCanvasState("The canvas is currently EMPTY (0 nodes, 0 edges).")).toBe(false);

    const liveCanvas = `### EXISTING CANVAS NODES (3)
- **Orders DB** [id: \`db_orders\`, type: \`database\`]
- **Orders Service** [id: \`svc_orders\`, type: \`service\`]
- **Orders Page** [id: \`page_orders\`, type: \`webPage\`] route=/orders, access=private`;
    expect(hasLiveCanvasState(liveCanvas)).toBe(true);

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
            intent: "EDIT_SYSTEM",
            affectsRequirements: true,
            readyForRequirementsSync: false,
            planDecision: "not_applicable",
          }),
        });
      }
      if (sys.includes("Return the FULL updated requirements as JSON only")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            functional: [
              "[Page /orders | Orders Page | private] View and manage orders",
              "[Page /analytics | Analytics | private] View order analytics",
            ],
            nonFunctional: ["Protected / Hybrid"],
            assumptions: [],
          }),
        });
      }
      return new AIMessageChunk({
        content: "Questions about analytics?\n<!-- DISCOVERY_DRAFT -->\nPages:\n  private (logged in):\n    - /orders (Orders Page)\n    - /analytics (Analytics)\n<!-- /DISCOVERY_DRAFT -->",
      });
    });

    const agentNodes = createAgentNodes(mockLlm);
    const reqNodes = createRequirementsAndPlanNodes(mockLlm);

    const baseState = makeTestState({
      phase: 1,
      canvasStateContext: liveCanvas,
      messages: [new HumanMessage("Add an analytics page on top of our orders system")],
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: DEFAULT_PLAN,
    });

    const intentUpdate = await agentNodes.intentIdentifier(baseState, {});
    expect(invokedPrompts[0]).toContain("Live Canvas State (Current Codebase):");
    expect(invokedPrompts[0]).toContain("svc_orders");

    const mergedState = { ...baseState, ...intentUpdate };
    expect(routeAfterIntent(mergedState)).toBe("requirementsAgent");

    await reqNodes.requirementsAgent(mergedState, {});
    const reqPrompt = invokedPrompts[1] ?? "";
    expect(reqPrompt).toContain("Existing Live Canvas State (CURRENT CODEBASE STATE");
    expect(reqPrompt).toContain("svc_orders");
    expect(reqPrompt).toContain("route=/orders");
    expect(reqPrompt).toContain("NEVER use markdown tables");
    expect(reqPrompt).toContain("<!-- DISCOVERY_DRAFT -->");
    expect(reqPrompt).toContain("private (logged in):");

    const syncRes = await reqNodes.syncRequirements(mergedState, {});
    const syncPrompt = invokedPrompts[2] ?? "";
    expect(syncPrompt).toContain("Existing Live Canvas State (CURRENT CODEBASE STATE");
    expect(syncPrompt).toContain("db_orders");
    expect(syncRes.requirements?.status).toBe("confirmed");

    const phase1PlanPrompt = buildArchitecturePlanPrompt({
      activePhase: 1,
      req: syncRes.requirements ?? DEFAULT_REQUIREMENTS,
      priorPlan: DEFAULT_PLAN,
      isRevision: false,
      canvasStateContext: liveCanvas,
    });
    expect(phase1PlanPrompt).toContain("Existing Live Canvas Topology (CURRENT CODEBASE STATE");
    expect(phase1PlanPrompt).toContain("svc_orders");
    expect(phase1PlanPrompt).toContain("reusing their exact IDs, table names, routes, and endpoints");
  });

  it("bypasses LLM calls for trivial greetings and deterministic stage triggers while compressing large specs and tool history", async () => {
    const routerModel = createStubChatModel();
    const chatModel = createStubChatModel();
    const verifierModel = createStubChatModel();
    const plannerModel = createStubChatModel();
    const builderModel = createStubChatModel();

    const routerSpy = vi.spyOn(routerModel, "invoke");
    const chatSpy = vi.spyOn(chatModel, "invoke");

    const tieredNodes = createAgentNodes({
      router: routerModel,
      chat: chatModel,
      verifier: verifierModel,
      planner: plannerModel,
      builder: builderModel,
    });

    const manySpecs = Array.from({ length: 26 }, (_, idx) => `[Page /p${idx} | Page ${idx} | private] Feature ${idx}`);
    const hiState = makeTestState({
      messages: [new HumanMessage("hi")],
      requirements: {
        functional: manySpecs,
        nonFunctional: ["Protected / Hybrid"],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "Design", status: "edges_built" },
    });

    const hiIntent = await tieredNodes.intentIdentifier(hiState, {});
    expect(hiIntent.intent).toBe("CHAT");
    expect(routerSpy).not.toHaveBeenCalled();

    const hiChat = await tieredNodes.chatAgent({ ...hiState, ...hiIntent }, {});
    expect(String(hiChat.messages[0]?.content)).toContain("Hello!");
    expect(chatSpy).not.toHaveBeenCalled();

    // Deterministic stage approval & plan proposal also skip intentIdentifier LLM
    const approvalIntent = await tieredNodes.intentIdentifier(
      makeTestState({
        messages: [new HumanMessage("Approve Schema and execute Stage 2")],
        requirements: { functional: manySpecs, nonFunctional: [], assumptions: [], status: "confirmed" },
        implementationPlan: { content: "Design", status: "schema_built" },
      }),
      {},
    );
    expect(approvalIntent.planDecision).toBe("approve");
    expect(approvalIntent.intent).toBe("EDIT_SYSTEM");
    expect(routerSpy).not.toHaveBeenCalled();

    // Oversized spec lists are compacted in buildIntentIdentifierPrompt
    const compactIntentPrompt = buildIntentIdentifierPrompt({
      hasPriorAssistantTurns: false,
      existing: { functional: manySpecs, nonFunctional: [], assumptions: [], status: "confirmed" },
      plan: DEFAULT_PLAN,
      conversationContext: "HUMAN: what is on the canvas?",
    });
    expect(compactIntentPrompt).toContain("(+18 more)");
    expect(compactIntentPrompt).not.toContain("/p25");

    // sliceCurrentTurnMessages drops old ToolMessages and truncates superseded tool outputs while keeping latest batch
    const hugePayload = "x".repeat(600);
    const sliced = sliceCurrentTurnMessages([
      new HumanMessage("Turn 1"),
      new AIMessage({ content: "", tool_calls: [{ id: "old_tc", name: "old_tool", args: {} }] }),
      new ToolMessage({ content: hugePayload, tool_call_id: "old_tc", name: "old_tool" }),
      new AIMessage("Turn 1 done"),
      new HumanMessage("Turn 2"),
      new AIMessage({ content: "", tool_calls: [{ id: "tc_1", name: "tool_1", args: {} }] }),
      new ToolMessage({ content: hugePayload, tool_call_id: "tc_1", name: "tool_1" }),
      new AIMessage({ content: "", tool_calls: [{ id: "tc_2", name: "tool_2", args: {} }] }),
      new ToolMessage({ content: hugePayload, tool_call_id: "tc_2", name: "tool_2" }),
    ]);

    expect(sliced.some((m) => m.type === "tool" && (m as ToolMessage).tool_call_id === "old_tc")).toBe(false);
    const supersededTool = sliced.find((m) => m.type === "tool" && (m as ToolMessage).tool_call_id === "tc_1");
    expect(String(supersededTool?.content)).toContain("[truncated; see Live Canvas State]");
    const latestTool = sliced.find((m) => m.type === "tool" && (m as ToolMessage).tool_call_id === "tc_2");
    expect(String(latestTool?.content)).toBe(hugePayload);
  });

  it("routes direct server/component edit requests directly to canvasAgent instead of throwing Design Spec or Discovery Card", async () => {
    const routerModel = createStubChatModel();
    const routerSpy = vi.spyOn(routerModel, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          intent: "EDIT_SYSTEM",
          affectsRequirements: false,
          readyForRequirementsSync: false,
          planDecision: "not_applicable",
        }),
      }),
    );

    const builderModel = createStubChatModel();
    let capturedBuilderSystem = "";
    let boundToolNames: string[] = [];
    vi.spyOn(builderModel, "bindTools").mockImplementation((boundTools) => {
      boundToolNames = (boundTools as Array<{ name: string }>).map((t) => t.name);
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedBuilderSystem = String(msgs[0]?.content ?? "");
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "svc_1",
            name: "upsert_service",
            args: { label: "Conversation Server", techStack: "express" },
          },
        ],
      });
    });

    const verifierModel = createStubChatModel();
    let capturedVerifyPrompt = "";
    vi.spyOn(verifierModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedVerifyPrompt = String(msgs[0]?.content ?? "");
      return new AIMessageChunk({
        content: JSON.stringify({
          passed: true,
          missingItems: [],
          summary: "Added Conversation Server with POST /conversations endpoint.",
        }),
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: verifierModel,
      planner: routerModel,
      builder: builderModel,
    });

    const userMsg = new HumanMessage("can you add a simple server? to create a conversation?");

    // 1. Confirmed requirements + none/proposed plan -> must NOT hit planAgent
    for (const planStatus of ["none", "proposed", "edges_built"] as const) {
      const state = makeTestState({
        messages: [userMsg],
        requirements: {
          functional: ["[Page / | Home | public] Landing"],
          nonFunctional: ["Protected / Hybrid", "BetterAuth v1.6"],
          assumptions: [],
          status: "confirmed",
        },
        implementationPlan: {
          content: planStatus === "none" ? "" : "## Architecture\n- Existing plan",
          status: planStatus,
        },
      });
      const update = await nodes.intentIdentifier(state, {});
      expect(update.directCanvasEdit).toBe(true);
      expect(update.intent).toBe("EDIT_SYSTEM");
      expect(update.requirements).toBeUndefined();
      expect(update.implementationPlan).toBeUndefined();
      expect(routeAfterIntent({ ...state, ...update })).toBe("canvasAgent");
    }

    // 2. Pending requirements + empty canvas -> still goes directly to canvasAgent
    const pendingState = makeTestState({
      messages: [userMsg],
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: DEFAULT_PLAN,
    });
    const pendingUpdate = await nodes.intentIdentifier(pendingState, {});
    expect(pendingUpdate.directCanvasEdit).toBe(true);
    expect(routeAfterIntent({ ...pendingState, ...pendingUpdate })).toBe("canvasAgent");
    expect(routerSpy).not.toHaveBeenCalled();

    // 3. canvasAgent asks for endpoints list, actions, and server config before creating an underspecified service
    const serviceClarifyRes = await nodes.canvasAgent(
      { ...pendingState, ...pendingUpdate },
      {},
    );
    expect(boundToolNames).toHaveLength(0);
    expect(String(serviceClarifyRes.messages[0]?.content ?? "")).not.toContain("<!-- DISCOVERY_CARD -->");

    // 3b. Once the user answers with endpoints, actions & server config, intent routes back and executes tools
    const serviceFollowUpMsgs = [
      userMsg,
      serviceClarifyRes.messages[0]!,
      new HumanMessage(
        "POST /conversations (protected, validate body and insert into conversations table), GET /conversations (protected, list user conversations). Express on port 3001, CORS enabled, rate limit 100/m.",
      ),
    ];
    const followUpIntent = await nodes.intentIdentifier(
      { ...pendingState, messages: serviceFollowUpMsgs },
      {},
    );
    expect(followUpIntent.directCanvasEdit).toBe(true);
    const canvasRes = await nodes.canvasAgent(
      { ...pendingState, ...followUpIntent, messages: serviceFollowUpMsgs },
      {},
    );
    expect(boundToolNames).toContain("upsert_service");
    expect(boundToolNames).toContain("upsert_service_endpoint");
    expect(capturedBuilderSystem).toContain("DIRECT CANVAS EDIT MODE");
    expect(capturedBuilderSystem).not.toContain("Do not use any tools");
    expect((canvasRes.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe("upsert_service");

    // 4. verifyAgent uses INCREMENTAL / EDIT SCOPE and does not emit STAGE_APPROVAL_CARD
    const verifyRes = await nodes.verifyAgent(
      makeTestState({
        messages: [userMsg],
        directCanvasEdit: true,
        implementationPlan: { content: "## Old Plan", status: "edges_built" },
      }),
      {},
    );
    expect(capturedVerifyPrompt).toContain("INCREMENTAL / EDIT SCOPE");
    expect(verifyRes.implementationPlan).toBeUndefined();
    expect(String(verifyRes.messages[0]?.content)).not.toContain("<!-- STAGE_APPROVAL_CARD -->");

    // 5. Plan revision explicitly mentioning design plan still routes to planAgent
    routerSpy.mockResolvedValueOnce(
      new AIMessageChunk({
        content: JSON.stringify({
          intent: "EDIT_SYSTEM",
          affectsRequirements: false,
          readyForRequirementsSync: false,
          planDecision: "revise",
        }),
      }),
    );
    const revisePlanState = makeTestState({
      messages: [
        new AIMessage("<!-- DESIGN_SPEC_CARD -->\n## Architecture"),
        new HumanMessage("Revise the design plan: add a simple server"),
      ],
      requirements: {
        functional: ["[Page / | Home | public] Landing"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## Architecture", status: "proposed" },
    });
    const reviseUpdate = await nodes.intentIdentifier(revisePlanState, {});
    expect(reviseUpdate.directCanvasEdit).toBe(false);
    expect(routeAfterIntent({ ...revisePlanState, ...reviseUpdate })).toBe("planAgent");
  });

  it("audits and surfaces unmapped db_operation inputBindings in formatCanvasState and auditCanvasInvariants", () => {
    const baseSnapshot = {
      rawNodes: [
        {
          nodeId: "ent_conv",
          type: "entity",
          position: { x: 0, y: 0 },
          data: {
            label: "conversations",
            tableName: "conversations",
            columns: [
              { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
              { name: "title", type: "text", isNotNull: true },
            ],
          },
        },
        {
          nodeId: "svc_1",
          type: "service",
          position: { x: 200, y: 0 },
          data: { label: "Conversations API", techStack: "express" as const, port: "3001" },
        },
      ],
      rawEdges: [],
      endpoints: [
        {
          id: "ep_create",
          nodeId: "svc_1",
          name: "/api/conversations",
          type: "POST",
          pipelineSteps: [
            {
              id: "step_1",
              name: "createConversation",
              type: "db_operation" as const,
              tableNodeId: "ent_conv",
              operationId: "createConversation",
              inputBindings: [],
            },
          ],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const warnings = auditCanvasInvariants(baseSnapshot);
    expect(warnings.some((w) => w.includes("unmapped `db_operation` input variables (title)"))).toBe(true);

    const formattedUnmapped = formatCanvasState({
      nodes: baseSnapshot.rawNodes.map((n) => ({ ...n, id: n.nodeId })),
      edges: [],
      endpoints: baseSnapshot.endpoints,
      events: [],
      identityProviders: [],
    });
    expect(formattedUnmapped).toContain("unmappedDbSteps=[createConversation(missing=[title])]");
    expect(formattedUnmapped).toContain("ops=[findAllConversations(), findConversationById(id), createConversation(title)");

    const mappedEndpointWithoutContract = {
      ...baseSnapshot.endpoints[0]!,
      pipelineSteps: [
        {
          ...baseSnapshot.endpoints[0]!.pipelineSteps[0]!,
          inputBindings: [{ argName: "title", source: { kind: "req_body", field: "title" } }],
        },
      ],
    };
    const contractMismatchWarnings = auditCanvasInvariants({
      ...baseSnapshot,
      endpoints: [mappedEndpointWithoutContract],
    });
    expect(
      contractMismatchWarnings.some(
        (w) =>
          w.includes("has invalid/missing mapping(s):") &&
          w.includes('Request Body has no declared fields; "title" does not exist'),
      ),
    ).toBe(true);

    const mappedEndpoint = {
      ...mappedEndpointWithoutContract,
      requestBody: {
        id: "req_conv",
        fields: [{ id: "f_title", name: "title", type: "string", required: true }],
      },
    };
    expect(auditCanvasInvariants({ ...baseSnapshot, endpoints: [mappedEndpoint] })).toEqual([]);
  });

  it("surfaces LangGraph thread_id, message, and pathParam step mismatch errors in formatCanvasState and auditCanvasInvariants", () => {
    const lgSnapshot = {
      rawNodes: [
        {
          nodeId: "lg_1",
          type: "langgraph",
          position: { x: 400, y: 0 },
          data: {
            label: "AIConsultantAgent",
            memoryConfig: { enabled: true, checkpointer: "postgres" },
            stateChannels: [{ key: "messages", type: "messages" as const, reducer: "add_messages" }],
          },
        },
        {
          nodeId: "svc_1",
          type: "service",
          position: { x: 100, y: 0 },
          data: { label: "Chat API", techStack: "express" as const, port: "3001" },
        },
      ],
      rawEdges: [],
      endpoints: [
        {
          id: "ep_chat",
          nodeId: "svc_1",
          name: "/api/chat",
          type: "POST",
          pathParams: [],
          queryParams: [],
          headers: [],
          requestBody: {
            id: "req_chat",
            fields: [{ id: "f_msg", name: "message", type: "string", required: true }],
          },
          pipelineSteps: [
            {
              id: "step_lg",
              name: "Invoke AI Agent",
              type: "langgraph_invoke",
              enabled: true,
              langGraphTargetNodeId: "lg_1",
              langGraphThreadIdSource: "body.thread_id",
              langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
            },
          ],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const formatted = formatCanvasState({
      nodes: lgSnapshot.rawNodes.map((n) => ({ ...n, id: n.nodeId })),
      edges: [],
      endpoints: lgSnapshot.endpoints,
      events: [],
      identityProviders: [],
    });
    expect(formatted).toContain("### DETECTED PIPELINE / STEP ERRORS (1)");
    expect(formatted).toContain(
      '**Chat API** (serviceNodeId=`svc_1`, endpointId=`ep_chat`) `POST /api/chat` step "Invoke AI Agent": thread_id: Field "thread_id" is not declared in Request Body.',
    );
    expect(formatted).toContain("body=[message]");
    expect(formatted).toContain("pipeline=[1:langgraph_invoke:Invoke AI Agent(target=lg_1)]");
    expect(formatted).toContain(
      'stepErrors=[Invoke AI Agent(thread_id: Field "thread_id" is not declared in Request Body.)]',
    );

    const chatPrompt = buildChatAssistantPrompt(`${formatted}\n${"x".repeat(2500)}`);
    expect(chatPrompt).toContain("### DETECTED PIPELINE / STEP ERRORS (1)");
    expect(chatPrompt).toContain('Field "thread_id" is not declared in Request Body.');

    const warnings = auditCanvasInvariants(lgSnapshot);
    expect(
      warnings.some(
        (w) =>
          w.includes("has invalid/missing mapping(s):") &&
          w.includes('Field "thread_id" is not declared in Request Body'),
      ),
    ).toBe(true);
  });

  it("recovers via sequential reduced core toolset when full toolset repeatedly hits JSON parse errors", async () => {
    let attempts = 0;
    const boundToolCounts: number[] = [];
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation((boundTools) => {
      boundToolCounts.push((boundTools as unknown[]).length);
      return mockLlm;
    });
    vi.spyOn(mockLlm, "invoke").mockImplementation(async () => {
      attempts += 1;
      if (attempts <= 3) {
        throw new Error("Failed to parse tool call arguments as JSON");
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [{ id: "ok_1", name: "upsert_service", args: { label: "API" } }],
      });
    });

    const nodes = createAgentNodes(mockLlm);
    const res = await nodes.canvasAgent(
      makeTestState({
        messages: [
          new HumanMessage(
            "add an orders service with POST /orders (protected, validates items and inserts order), port 3001 with CORS enabled",
          ),
        ],
        directCanvasEdit: true,
      }),
      {},
    );

    expect(attempts).toBe(4);
    expect(boundToolCounts[0]).toBeGreaterThan(20);
    expect(boundToolCounts[boundToolCounts.length - 1]).toBeLessThanOrEqual(8);
    expect((res.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe("upsert_service");
  });

  it("routes WebPage action-to-endpoint requests directly to canvasAgent without confirmation and audits disconnected api_call actions", async () => {
    const routerModel = createStubChatModel();
    const routerSpy = vi.spyOn(routerModel, "invoke");
    const builderModel = createStubChatModel();
    let capturedBuilderSystem = "";
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => builderModel);
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedBuilderSystem = String(msgs[0]?.content ?? "");
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "sec_1",
            name: "upsert_web_page_section",
            args: {
              webPageNodeId: "page_new_conv",
              name: "Create Conversation",
              actions: [
                {
                  name: "createConversation",
                  event: "submit",
                  actionSteps: [{ type: "api_call", method: "POST", route: "/conversations" }],
                },
              ],
            },
          },
        ],
      });
    });

    const verifierModel = createStubChatModel();
    let capturedVerifyPrompt = "";
    vi.spyOn(verifierModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedVerifyPrompt = String(msgs[0]?.content ?? "");
      return new AIMessageChunk({
        content: JSON.stringify({
          passed: true,
          missingItems: [],
          summary: "Connected New Conversation page action to POST /conversations.",
        }),
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: verifierModel,
      planner: routerModel,
      builder: builderModel,
    });

    const phrases = [
      "fine now add a action to create the conversation",
      "yes please add an action on the page to invoke the create conversation",
      "connect the New Conversation page with POST /conversations",
    ];

    for (const phrase of phrases) {
      for (const planStatus of ["none", "proposed", "schema_built", "nodes_built", "edges_built"] as const) {
        const state = makeTestState({
          messages: [
            new AIMessage("<!-- STAGE_APPROVAL_CARD -->\nBuilt nodes."),
            new HumanMessage(phrase),
          ],
          requirements: {
            functional: ["[Page /conversations/new | New Conversation | public] Create conversation"],
            nonFunctional: [],
            assumptions: [],
            status: "confirmed",
          },
          implementationPlan: {
            content: planStatus === "none" ? "" : "## Architecture\n- Chat App",
            status: planStatus,
          },
        });
        const update = await nodes.intentIdentifier(state, {});
        expect(update.directCanvasEdit).toBe(true);
        expect(update.intent).toBe("EDIT_SYSTEM");
        expect(update.planDecision).toBe("not_applicable");
        expect(routeAfterIntent({ ...state, ...update })).toBe("canvasAgent");
      }
    }
    expect(routerSpy).not.toHaveBeenCalled();

    // Builder prompt explicitly instructs single-edge page->service wiring without confirmation
    await nodes.canvasAgent(
      makeTestState({
        messages: [new HumanMessage("yes please add an action on the page to invoke the create conversation")],
        directCanvasEdit: true,
      }),
      {},
    );
    expect(capturedBuilderSystem).toContain("DIRECT CANVAS EDIT MODE");
    expect(capturedBuilderSystem).toContain("without asking for explicit confirmation");
    expect(capturedBuilderSystem).toContain("events-<actId>");

    // Verifier prompt includes the single-edge topology rule for WebPage -> Service endpoint
    await nodes.verifyAgent(
      makeTestState({
        messages: [new HumanMessage("yes please add an action on the page to invoke the create conversation")],
        directCanvasEdit: true,
      }),
      {},
    );
    expect(capturedVerifyPrompt).toContain("Graph Topology Rule for WebPage -> Service Endpoint");
    expect(capturedVerifyPrompt).toContain("NEVER require a second separate edge");

    // auditCanvasInvariants flags disconnected api_call actions and clears once single edge exists
    const disconnectedSnapshot = {
      rawNodes: [
        {
          nodeId: "webapp_1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WebApp",
            zones: [{ id: "public", name: "Public", handleId: "public-in", accessType: "public" as const }],
          },
        },
        {
          nodeId: "page_new_conv",
          type: "webPage",
          position: { x: 300, y: 0 },
          data: {
            label: "New Conversation",
            route: "/conversations/new",
            sections: [
              {
                id: "sec_1",
                name: "Form",
                actions: [
                  {
                    id: "act_create",
                    name: "createConversation",
                    event: "submit",
                    actionSteps: [
                      {
                        id: "astep_1",
                        order: 0,
                        type: "api_call" as const,
                        method: "POST",
                        route: "/conversations",
                        serviceNodeId: "svc_conv",
                        endpointId: "ep_create",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
        {
          nodeId: "svc_conv",
          type: "service",
          position: { x: 600, y: 0 },
          data: { label: "Conversation Service", techStack: "express" as const, port: "3001" },
        },
      ],
      rawEdges: [
        {
          edgeId: "e_zone",
          source: "webapp_1",
          target: "page_new_conv",
          type: "connection",
          sourceHandle: "public-in",
          targetHandle: "page-in",
        },
      ],
      endpoints: [
        {
          id: "ep_create",
          nodeId: "svc_conv",
          name: "/conversations",
          type: "POST",
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const missingWarnings = auditCanvasInvariants(disconnectedSnapshot);
    expect(
      missingWarnings.some(
        (w) =>
          w.includes('action "createConversation"') &&
          w.includes("events-act_create") &&
          w.includes("endpoint-in-ep_create"),
      ),
    ).toBe(true);

    const formatted = formatCanvasState({
      nodes: disconnectedSnapshot.rawNodes.map((n) => ({ ...n, id: n.nodeId })),
      edges: disconnectedSnapshot.rawEdges.map((e) => ({ ...e, id: e.edgeId })),
      endpoints: disconnectedSnapshot.endpoints,
      events: [],
      identityProviders: [],
    });
    expect(formatted).toContain("flow=[api_call POST /conversations]");

    const connectedWarnings = auditCanvasInvariants({
      ...disconnectedSnapshot,
      rawEdges: [
        ...disconnectedSnapshot.rawEdges,
        {
          edgeId: "e_action_ep",
          source: "page_new_conv",
          target: "svc_conv",
          type: "connection",
          sourceHandle: "events-act_create",
          targetHandle: "endpoint-in-ep_create",
        },
      ],
    });
    expect(connectedWarnings).toEqual([]);
  });

  it("asks public vs private first, then asks Access control when private, before adding a webpage", async () => {
    const routerModel = createStubChatModel();
    const routerSpy = vi.spyOn(routerModel, "invoke");
    const builderModel = createStubChatModel();

    let capturedPrompts: string[] = [];
    let toolBindingCount = 0;
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);

      if (sys.includes("NOT yet specified whether it should be **public** or **private**")) {
        return new AIMessageChunk({
          content: "Should the `/settings` webpage be **public** or **private**? What requirements and actions should it have?",
        });
      }
      if (sys.includes("ask ONLY about this page's **access control**, **requirements**, and **actions**")) {
        return new AIMessageChunk({
          content:
            "Since `/settings` will be private, what **access control** should apply, and what specific requirements and **actions** should this page support?",
        });
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "tc_page_1",
            name: "upsert_web_page",
            args: { label: "Settings", route: "/settings", accessType: "role-gated", allowedRoles: ["admin"] },
          },
        ],
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    const baseAppState = makeTestState({
      canvasStateContext: `### EXISTING CANVAS NODES (2)\n- **App** [id: \`webapp_1\`, type: \`webApp\`]\n  zones: public(handle="public-in", access=public)`,
      requirements: {
        functional: ["[Page / | Landing | public] Home"],
        nonFunctional: ["Public / Unsecured"],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    // Turn 1: User asks to add a webpage without specifying public vs private -> asks public or private, NO tools bound/called
    const turn1Messages = [new HumanMessage("add a settings webpage")];
    const turn1Intent = await nodes.intentIdentifier(
      { ...baseAppState, messages: turn1Messages },
      {},
    );
    expect(turn1Intent.directCanvasEdit).toBe(true);
    expect(routeAfterIntent({ ...baseAppState, ...turn1Intent, messages: turn1Messages })).toBe("canvasAgent");

    const turn1Res = await nodes.canvasAgent(
      { ...baseAppState, ...turn1Intent, messages: turn1Messages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(String(turn1Res.messages[0]?.content)).toContain("public");
    expect(String(turn1Res.messages[0]?.content)).toContain("private");
    expect(
      shouldContinue({
        ...baseAppState,
        ...turn1Intent,
        messages: [...turn1Messages, ...turn1Res.messages],
      }),
    ).toBe("__end__");

    // Turn 2a: User answers "public" -> ready immediately with public directive and tools bound
    const turn2PublicMessages = [
      ...turn1Messages,
      turn1Res.messages[0]!,
      new HumanMessage("public"),
    ];
    const turn2PublicIntent = await nodes.intentIdentifier(
      { ...baseAppState, messages: turn2PublicMessages },
      {},
    );
    expect(turn2PublicIntent.directCanvasEdit).toBe(true);
    expect(turn2PublicIntent.intent).toBe("EDIT_SYSTEM");
    expect(
      routeAfterIntent({ ...baseAppState, ...turn2PublicIntent, messages: turn2PublicMessages }),
    ).toBe("canvasAgent");

    await nodes.canvasAgent(
      { ...baseAppState, ...turn2PublicIntent, messages: turn2PublicMessages },
      {},
    );
    expect(toolBindingCount).toBe(1);
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain('accessType: "public"');

    // Turn 2b: User answers "private" -> MUST ask Access control question, still NO tools bound
    toolBindingCount = 0;
    const turn2PrivateMessages = [
      ...turn1Messages,
      turn1Res.messages[0]!,
      new HumanMessage("private"),
    ];
    const turn2PrivateIntent = await nodes.intentIdentifier(
      { ...baseAppState, messages: turn2PrivateMessages },
      {},
    );
    expect(turn2PrivateIntent.directCanvasEdit).toBe(true);
    const turn2PrivateRes = await nodes.canvasAgent(
      { ...baseAppState, ...turn2PrivateIntent, messages: turn2PrivateMessages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(String(turn2PrivateRes.messages[0]?.content).toLowerCase()).toContain("access control");
    const accessPrompt = capturedPrompts[capturedPrompts.length - 1] ?? "";
    expect(accessPrompt).toContain("No Auth node is on the canvas yet");
    expect(accessPrompt).toContain("Page requirements & actions");
    expect(accessPrompt).not.toMatch(/betterauth[\s\S]*(role-gated|org-gated)/i);
    expect(
      shouldContinue({
        ...baseAppState,
        ...turn2PrivateIntent,
        implementationPlan: { content: "## App", status: "nodes_approved" },
        messages: [...turn2PrivateMessages, ...turn2PrivateRes.messages],
      }),
    ).toBe("__end__");

    // Turn 3: User answers Access control ("only admin role") -> proceeds to build with Auth Protection checklist
    const turn3Messages = [
      ...turn2PrivateMessages,
      turn2PrivateRes.messages[0]!,
      new HumanMessage("only admin role"),
    ];
    const turn3Intent = await nodes.intentIdentifier(
      { ...baseAppState, messages: turn3Messages },
      {},
    );
    expect(turn3Intent.directCanvasEdit).toBe(true);
    const turn3Res = await nodes.canvasAgent(
      { ...baseAppState, ...turn3Intent, messages: turn3Messages },
      {},
    );
    expect(toolBindingCount).toBe(1);
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain("MANDATORY AUTH PROTECTION CHECKLIST");
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain('accessType: "role-gated"');
    expect((turn3Res.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe("upsert_web_page");

    // Saying "add a private settings webpage" directly skips Q1 and asks Access control immediately
    const directPrivateAnalysis = analyzeWebPageAdditionConversation([
      new HumanMessage("add a private settings webpage"),
    ]);
    expect(directPrivateAnalysis.status).toBe("needs_access_control");

    // Adding an action on an existing page is NOT flagged as adding a new webpage
    expect(
      analyzeWebPageAdditionConversation([
        new HumanMessage("yes please add an action on the page to invoke the create conversation"),
      ]).status,
    ).toBe("not_applicable");

    // Replying "yes, private" when plan.status === "proposed" does NOT hijack as plan approval
    const proposedApprovalGuard = await nodes.intentIdentifier(
      makeTestState({
        ...baseAppState,
        implementationPlan: { content: "## App", status: "proposed" },
        messages: [...turn1Messages, turn1Res.messages[0]!, new HumanMessage("yes, private")],
      }),
      {},
    );
    expect(proposedApprovalGuard.planDecision).toBe("not_applicable");
    expect(proposedApprovalGuard.directCanvasEdit).toBe(true);
    expect(routerSpy).not.toHaveBeenCalled();

    // Direct-edit audit filter surfaces auth/zone warnings when editing webpages, hides them for unrelated backend edits
    const sampleWarnings = [
      'WebApp "app_1" has protected zones but no connected `auth` node (`auth-out` -> `auth-in`).',
      'Protected WebPage "page_1" (/settings) is wired to public zone "public"; wire it to a protected zone handle instead.',
      'Service node "svc_1" (webApp) is a misconfigured WebApp.',
    ];
    expect(
      filterAuditWarningsForDirectEdit(sampleWarnings, { isWebPageOrAuthEdit: false }),
    ).toEqual(['Service node "svc_1" (webApp) is a misconfigured WebApp.']);
    expect(
      filterAuditWarningsForDirectEdit(sampleWarnings, { isWebPageOrAuthEdit: true }),
    ).toHaveLength(3);
  });

  it("detects when a requested webpage already exists on the canvas and asks whether to update it or use a new route", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    let capturedPrompts: string[] = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockRejectedValue(new Error("stub_offline"));
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);
      if (sys.includes("**already exists** on the canvas")) {
        return new AIMessageChunk({
          content:
            "A **Settings** page (`/settings`, private) already exists on the canvas. Would you like to update the existing `/settings` page or create a new page with a different route (and should it be public or private)?",
        });
      }
      if (sys.includes("NOT yet specified whether it should be **public** or **private**")) {
        return new AIMessageChunk({
          content: "Should `/account/settings` be a **public** or **private** webpage?",
        });
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "tc_update_1",
            name: "upsert_web_page",
            args: { nodeId: "page_settings", label: "Settings", route: "/settings", accessType: "private" },
          },
        ],
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    const canvasWithSettings = [
      "### EXISTING CANVAS NODES (3)",
      "- **WebApp** [id: `webapp_1`, type: `webApp`]",
      '  zones: public(handle="public-in", access=public); private(handle="private-in", access=protected)',
      "- **Auth** [id: `auth_1`, type: `auth`]",
      "- **Settings** [id: `page_settings`, type: `webPage`]",
      "  route=/settings, isLayout=false, zoneId=private, access=private, renderMode=client",
    ].join("\n");

    const state = makeTestState({
      canvasStateContext: canvasWithSettings,
      requirements: {
        functional: ["[Page /settings | Settings | private] Manage settings"],
        nonFunctional: ["Protected / Hybrid"],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    // 1. User says "add a new settings page" when /settings already exists -> asks update vs new route, NO tools bound
    const turn1Messages = [new HumanMessage("add a new settings page")];
    const turn1Intent = await nodes.intentIdentifier({ ...state, messages: turn1Messages }, {});
    expect(turn1Intent.directCanvasEdit).toBe(true);
    const turn1Res = await nodes.canvasAgent(
      { ...state, ...turn1Intent, messages: turn1Messages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(String(turn1Res.messages[0]?.content)).toContain("already exists");
    expect(capturedPrompts[0]).toContain("page_settings");

    // 2a. User replies "update the existing one" -> updates page_settings in place with tools bound
    const updateMessages = [
      ...turn1Messages,
      turn1Res.messages[0]!,
      new HumanMessage("update the existing one"),
    ];
    const updateIntent = await nodes.intentIdentifier({ ...state, messages: updateMessages }, {});
    expect(updateIntent.directCanvasEdit).toBe(true);
    await nodes.canvasAgent({ ...state, ...updateIntent, messages: updateMessages }, {});
    expect(toolBindingCount).toBe(1);
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain('nodeId: "page_settings"');

    // 2b. User replies with a distinct new route "/account/settings" -> moves to public/private question for new route
    toolBindingCount = 0;
    const newRouteMessages = [
      ...turn1Messages,
      turn1Res.messages[0]!,
      new HumanMessage("create a separate page at /account/settings"),
    ];
    const newRouteIntent = await nodes.intentIdentifier({ ...state, messages: newRouteMessages }, {});
    expect(newRouteIntent.directCanvasEdit).toBe(true);
    const newRouteRes = await nodes.canvasAgent(
      { ...state, ...newRouteIntent, messages: newRouteMessages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(String(newRouteRes.messages[0]?.content)).toContain("public");
    expect(String(newRouteRes.messages[0]?.content)).toContain("private");
  });

  it("asks update vs create new when adding a service that already exists, and handles both choices", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    const capturedPrompts: string[] = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockRejectedValue(new Error("stub_offline"));
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);
      if (sys.includes("**already exists** on the canvas") && sys.includes("svc_orders")) {
        return new AIMessageChunk({
          content:
            "An **Orders API** service (`svc_orders`) already exists on the canvas. Would you like to update the existing `Orders API` service or create a separate new service (with a different name)?",
        });
      }
      if (sys.includes("Endpoints & actions") && sys.includes("Server config")) {
        return new AIMessageChunk({
          content:
            "For the new Billing API service node, what list of endpoints (`METHOD /path`, protected vs public), detailed actions, events, and server config (framework, port, CORS, rate limit) would you like?",
        });
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_svc_1",
            name: "upsert_service",
            args: { nodeId: "svc_orders", label: "Orders API" },
          },
        ],
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });
    const state = makeTestState({
      canvasStateContext: [
        "### EXISTING CANVAS NODES (1)",
        "- **Orders API** [id: `svc_orders`, type: `service`]",
      ].join("\n"),
      requirements: {
        functional: ["Orders API"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    // 1. User asks to add a matching orders service -> asks update vs create separate (no tools bound)
    const turn1Messages = [new HumanMessage("add a new orders service")];
    const turn1Intent = await nodes.intentIdentifier({ ...state, messages: turn1Messages }, {});
    expect(turn1Intent.directCanvasEdit).toBe(true);
    const turn1Res = await nodes.canvasAgent(
      { ...state, ...turn1Intent, messages: turn1Messages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(String(turn1Res.messages[0]?.content)).toContain("already exists");
    expect(capturedPrompts[0]).toContain("svc_orders");

    // 2a. User replies "update the existing one" -> binds tools and instructs in-place update on svc_orders
    const updateMessages = [
      ...turn1Messages,
      turn1Res.messages[0]!,
      new HumanMessage("update the existing one"),
    ];
    const updateIntent = await nodes.intentIdentifier({ ...state, messages: updateMessages }, {});
    expect(updateIntent.directCanvasEdit).toBe(true);
    await nodes.canvasAgent({ ...state, ...updateIntent, messages: updateMessages }, {});
    expect(toolBindingCount).toBe(1);
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain('id: "svc_orders"');

    // 2b. User replies "create a separate service called Billing API" -> transitions to asking Billing API's endpoints, actions & server config
    toolBindingCount = 0;
    const separateMessages = [
      ...turn1Messages,
      turn1Res.messages[0]!,
      new HumanMessage("create a separate service called Billing API"),
    ];
    const separateIntent = await nodes.intentIdentifier({ ...state, messages: separateMessages }, {});
    expect(separateIntent.directCanvasEdit).toBe(true);
    const separateAskRes = await nodes.canvasAgent(
      { ...state, ...separateIntent, messages: separateMessages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain("Endpoints & actions");
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain("Server config");

    // 2c. User provides endpoints, actions & server config -> executes with tools bound
    const billingDetailsMessages = [
      ...separateMessages,
      separateAskRes.messages[0]!,
      new HumanMessage("POST /invoices (protected, validates amount and creates invoice), port 3002 with CORS enabled"),
    ];
    const billingDetailsIntent = await nodes.intentIdentifier(
      { ...state, messages: billingDetailsMessages },
      {},
    );
    expect(billingDetailsIntent.directCanvasEdit).toBe(true);
    const separateRes = await nodes.canvasAgent(
      { ...state, ...billingDetailsIntent, messages: billingDetailsMessages },
      {},
    );
    expect(toolBindingCount).toBe(1);
    expect((separateRes.messages[0] as AIMessage).tool_calls?.length).toBeGreaterThan(0);
  });

  it("asks update vs create new when adding an endpoint with matching method+route, while allowing a distinct method directly", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    const capturedPrompts: string[] = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const userContent = String(msgs[msgs.length - 1]?.content ?? "");
      if (userContent.includes("POST /conversations")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "unresolved",
            matchedCandidateId: "ep_create_conv",
            similarityPercent: 100,
            matchKind: "same",
            extractedNewName: null,
            extractedNewRoute: null,
            reason: "Exact same method and route",
          }),
        });
      }
      return new AIMessageChunk({
        content: JSON.stringify({
          intent: "unresolved",
          matchedCandidateId: null,
          similarityPercent: 0,
          matchKind: null,
          extractedNewName: null,
          extractedNewRoute: null,
          reason: "",
        }),
      });
    });
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);
      if (sys.includes("**already exists** on the canvas") && sys.includes("ep_create_conv")) {
        return new AIMessageChunk({
          content:
            "The endpoint `POST /conversations` (`ep_create_conv`) already exists on service `Conversations API` (`svc_conv`). Would you like to update the existing endpoint or create a separate one with a different route or method?",
        });
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_ep_1",
            name: "upsert_service_endpoint",
            args: { nodeId: "svc_conv", method: "GET", route: "/conversations" },
          },
        ],
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });
    const state = makeTestState({
      canvasStateContext: [
        "### EXISTING CANVAS NODES (1)",
        "- **Conversations API** [id: `svc_conv`, type: `service`]",
        '  endpoints: POST /conversations(id="ep_create_conv")',
      ].join("\n"),
      requirements: {
        functional: ["Conversations API"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    // 1. Conflicting POST /conversations -> asks without binding tools
    const conflictMessages = [new HumanMessage("add a POST /conversations endpoint")];
    const conflictIntent = await nodes.intentIdentifier({ ...state, messages: conflictMessages }, {});
    expect(conflictIntent.directCanvasEdit).toBe(true);
    const conflictRes = await nodes.canvasAgent(
      { ...state, ...conflictIntent, messages: conflictMessages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(String(conflictRes.messages[0]?.content)).toContain("already exists");
    expect(capturedPrompts[0]).toContain("ep_create_conv");

    // 2. Distinct method GET /conversations -> asks for detailed action + protected vs public before creating
    const distinctMessages = [new HumanMessage("add a GET /conversations endpoint")];
    const distinctIntent = await nodes.intentIdentifier({ ...state, messages: distinctMessages }, {});
    expect(distinctIntent.directCanvasEdit).toBe(true);
    const distinctAskRes = await nodes.canvasAgent(
      { ...state, ...distinctIntent, messages: distinctMessages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain("protected vs public");
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain("Detailed action");

    // 3. User replies with protection + detailed action -> executes upsert_service_endpoint immediately
    const distinctAnswerMessages = [
      ...distinctMessages,
      new AIMessage(
        "Should endpoint `GET /conversations` be **protected** or **public**, and what **detailed action** should it perform?",
      ),
      new HumanMessage("protected, fetches paginated conversations for the signed-in user from PostgreSQL and returns 200"),
    ];
    const distinctAnswerIntent = await nodes.intentIdentifier(
      { ...state, messages: distinctAnswerMessages },
      {},
    );
    expect(distinctAnswerIntent.directCanvasEdit).toBe(true);
    const distinctRes = await nodes.canvasAgent(
      { ...state, ...distinctAnswerIntent, messages: distinctAnswerMessages },
      {},
    );
    expect(toolBindingCount).toBe(1);
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain("requireAuth: true");
    expect((distinctRes.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_service_endpoint",
    );
  });

  it("asks update vs create separate when adding a SchemaView entity/table that already exists", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    const capturedPrompts: string[] = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockRejectedValue(new Error("stub_offline"));
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);
      return new AIMessageChunk({
        content:
          "An `orders` table (`ent_orders`) already exists in SchemaView. Would you like to update the existing `orders` table or create a separate new table (with a different name)?",
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });
    const state = makeTestState({
      canvasStateContext: [
        "### EXISTING CANVAS NODES (1)",
        "- **orders** [id: `ent_orders`, type: `entity`]",
        "  table=orders, columns: id(uuid, PK), total(integer)",
      ].join("\n"),
      requirements: {
        functional: ["Orders management"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    const turn1Messages = [new HumanMessage("add an orders table")];
    const turn1Intent = await nodes.intentIdentifier({ ...state, messages: turn1Messages }, {});
    expect(turn1Intent.directCanvasEdit).toBe(true);
    const turn1Res = await nodes.canvasAgent(
      { ...state, ...turn1Intent, messages: turn1Messages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(String(turn1Res.messages[0]?.content)).toContain("already exists");
    expect(capturedPrompts[0]).toContain("ent_orders");
  });

  it("handles partial answers when adding an endpoint by asking only the missing protected/public or detailed action", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    const capturedPrompts: string[] = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockRejectedValue(new Error("stub_offline"));
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);
      if (sys.includes("ONLY about what is missing") && sys.includes("Route access")) {
        return new AIMessageChunk({
          content:
            "Should `POST /webhooks/stripe` be **protected** or **public**, and what **detailed action** should it perform?",
        });
      }
      if (sys.includes("ONLY about what is missing") && sys.includes("Detailed action")) {
        return new AIMessageChunk({
          content:
            "Got it — it's a public endpoint. What **detailed action** should `POST /webhooks/stripe` perform step-by-step?",
        });
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_webhook_ep",
            name: "upsert_service_endpoint",
            args: {
              serviceNodeId: "svc_billing",
              method: "POST",
              route: "/webhooks/stripe",
              requireAuth: false,
            },
          },
        ],
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });
    const state = makeTestState({
      canvasStateContext: [
        "### EXISTING CANVAS NODES (1)",
        "- **Billing API** [id: `svc_billing`, type: `service`]",
      ].join("\n"),
      requirements: {
        functional: ["Billing API"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    // Turn 1: missing both protection and detailed action
    const turn1Messages = [new HumanMessage("add a POST /webhooks/stripe endpoint")];
    const turn1Intent = await nodes.intentIdentifier({ ...state, messages: turn1Messages }, {});
    const turn1Res = await nodes.canvasAgent(
      { ...state, ...turn1Intent, messages: turn1Messages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(capturedPrompts[0]).toContain("Route access (protected vs public)");
    expect(capturedPrompts[0]).toContain("Detailed action & logic");

    // Turn 2: user answers only "public" -> still asks ONLY for detailed action (not route access again)
    const turn2Messages = [
      ...turn1Messages,
      turn1Res.messages[0]!,
      new HumanMessage("public"),
    ];
    const turn2Intent = await nodes.intentIdentifier({ ...state, messages: turn2Messages }, {});
    expect(turn2Intent.directCanvasEdit).toBe(true);
    const turn2Res = await nodes.canvasAgent(
      { ...state, ...turn2Intent, messages: turn2Messages },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(capturedPrompts[1]).not.toContain("Route access (protected vs public)");
    expect(capturedPrompts[1]).toContain("Detailed action & logic");

    // Turn 3: user gives the detailed action -> proceeds with requireAuth: false and pipeline instructions
    const turn3Messages = [
      ...turn2Messages,
      turn2Res.messages[0]!,
      new HumanMessage(
        "verify Stripe webhook signature header, update subscription status in PostgreSQL, publish SubscriptionUpdated event, and return 200",
      ),
    ];
    const turn3Intent = await nodes.intentIdentifier({ ...state, messages: turn3Messages }, {});
    expect(turn3Intent.directCanvasEdit).toBe(true);
    const turn3Res = await nodes.canvasAgent(
      { ...state, ...turn3Intent, messages: turn3Messages },
      {},
    );
    expect(toolBindingCount).toBe(1);
    expect(capturedPrompts[2]).toContain("requireAuth: false");
    expect((turn3Res.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_service_endpoint",
    );
  });

  it("detects existing services with the same or similar name and asks whether to edit existing or add a new one", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    const capturedPrompts: string[] = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockImplementation(async () => {
      throw new Error("UNEXPECTED_ROUTER_CALL");
    });
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);
      if (sys.includes("already on the canvas") || sys.includes("**already exists** on the canvas")) {
        return new AIMessageChunk({
          content:
            "A similar service **ConversationService** (`svc_conv_1`) is already on the canvas. Would you like to edit the existing `ConversationService` or add a new one?",
        });
      }
      if (sys.includes("Service name") && sys.includes("Endpoints & actions")) {
        return new AIMessageChunk({
          content:
            "Sure — what distinct name, list of endpoints, detailed actions, and server config should the new service use?",
        });
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_edit_conv",
            name: "upsert_service",
            args: { nodeId: "svc_conv_1", label: "ConversationService" },
          },
        ],
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });
    const state = makeTestState({
      canvasStateContext: [
        "Backend Canvas Nodes:",
        '- [service] id: svc_conv_1, label: "ConversationService"',
      ].join("\n"),
      requirements: {
        functional: ["Conversation management"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    // 1. Same name ("add a new conversation service")
    const sameMsgs = [new HumanMessage("add a new conversation service")];
    const sameIntent = await nodes.intentIdentifier({ ...state, messages: sameMsgs }, {});
    expect(sameIntent.directCanvasEdit).toBe(true);
    await nodes.canvasAgent({ ...state, ...sameIntent, messages: sameMsgs }, {});
    expect(toolBindingCount).toBe(0);
    expect(capturedPrompts[0]).toContain("ConversationService");

    // 2. Similar name ("add a new chat conversation service") -> still catches ConversationService
    const similarMsgs = [new HumanMessage("add a new chat conversation service")];
    const similarIntent = await nodes.intentIdentifier({ ...state, messages: similarMsgs }, {});
    expect(similarIntent.directCanvasEdit).toBe(true);
    const similarRes = await nodes.canvasAgent(
      { ...state, ...similarIntent, messages: similarMsgs },
      {},
    );
    expect(toolBindingCount).toBe(0);
    expect(capturedPrompts[1]).toContain("similar");
    expect(capturedPrompts[1]).toContain("ConversationService");

    // 3a. User replies "add a new one" -> moves to asking distinct name + endpoints & server config (does not loop)
    const addNewMsgs = [
      ...similarMsgs,
      similarRes.messages[0]!,
      new HumanMessage("add a new one"),
    ];
    const addNewIntent = await nodes.intentIdentifier({ ...state, messages: addNewMsgs }, {});
    expect(addNewIntent.directCanvasEdit).toBe(true);
    await nodes.canvasAgent({ ...state, ...addNewIntent, messages: addNewMsgs }, {});
    expect(toolBindingCount).toBe(0);
    expect(capturedPrompts[2]).toContain("Service name");
    expect(capturedPrompts[2]).toContain("Endpoints & actions");

    // 3b. User replies "edit existing" -> updates svc_conv_1 in place with tools bound
    const editMsgs = [
      ...similarMsgs,
      similarRes.messages[0]!,
      new HumanMessage("edit existing"),
    ];
    const editIntent = await nodes.intentIdentifier({ ...state, messages: editMsgs }, {});
    expect(editIntent.directCanvasEdit).toBe(true);
    await nodes.canvasAgent({ ...state, ...editIntent, messages: editMsgs }, {});
    expect(toolBindingCount).toBe(1);
    expect(capturedPrompts[3]).toContain('id: "svc_conv_1"');
  });

  it("checks same and similar names across webPage, webAppNode, kafka, entityNode, db node, and endpoints", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    const capturedPrompts: string[] = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockImplementation(async () => {
      throw new Error("UNEXPECTED_ROUTER_CALL");
    });
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedPrompts.push(sys);
      return new AIMessageChunk({
        content:
          "A matching or similar component already exists on the canvas. Would you like to edit the existing one or add a new one?",
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    const fullCanvasState = makeTestState({
      canvasStateContext: [
        "### EXISTING CANVAS NODES (6)",
        "- **Main WebApp** [id: `webapp_main`, type: `webApp`]",
        "  zones: public(handle=\"public-in\", access=public)",
        "- **Settings** [id: `page_settings`, type: `webPage`]",
        "  route=/settings, isLayout=false, zoneId=public, access=public",
        "- **Orders API** [id: `svc_orders`, type: `service`]",
        '  endpoints: POST /conversations(id="ep_conv_1")',
        "- **orders** [id: `ent_orders`, type: `entity`]",
        "  table=orders, columns: id(uuid, PK)",
        "- **AnalyticsDatabase** [id: `db_analytics`, type: `database`]",
        "- **NotificationsKafka** [id: `kafka_notif`, type: `kafka`]",
      ].join("\n"),
      requirements: {
        functional: ["Full system"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    const promptsToTest = [
      { text: "add a new account settings page", expectedId: "page_settings" },
      { text: "add a webappnode", expectedId: "webapp_main" },
      { text: "add a kafka node for notifications", expectedId: "kafka_notif" },
      { text: "add a new order items entitynode", expectedId: "ent_orders" },
      { text: "add an analytics db node", expectedId: "db_analytics" },
      { text: "add a POST /api/v1/conversations endpoint", expectedId: "ep_conv_1" },
    ];

    for (const tc of promptsToTest) {
      const msgs = [new HumanMessage(tc.text)];
      const intentRes = await nodes.intentIdentifier({ ...fullCanvasState, messages: msgs }, {});
      expect(intentRes.directCanvasEdit).toBe(true);
      await nodes.canvasAgent({ ...fullCanvasState, ...intentRes, messages: msgs }, {});
      expect(toolBindingCount).toBe(0);
      expect(capturedPrompts[capturedPrompts.length - 1]).toContain(tc.expectedId);
    }
  });

  it("runs 2-step matching (>=50% algo -> AI): treats <50% as new without AI, treats AI <=50% as new, and asks clarity on AI >50%", async () => {
    const routerModel = createStubChatModel();
    const builderModel = createStubChatModel();
    const capturedBuilderPrompts: string[] = [];
    const step2MatcherPayloads: Array<{ system: string; user: string }> = [];
    let toolBindingCount = 0;

    vi.spyOn(routerModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const system = String(msgs[0]?.content ?? "");
      const userContent = String(msgs[msgs.length - 1]?.content ?? "");
      step2MatcherPayloads.push({ system, user: userContent });

      if (userContent.includes("BillingHub")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "create_new",
            matchedCandidateId: null,
            similarityPercent: 10,
            matchKind: null,
            extractedNewName: "BillingHub",
            extractedNewRoute: null,
            reason: "BillingHub is a separate domain",
          }),
        });
      }
      if (userContent.includes("order items")) {
        // Step 1 matched "orders" via stem overlap >=50%, but Step 2 AI scores semantic similarity <=50% -> new table!
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "unresolved",
            matchedCandidateId: null,
            similarityPercent: 25,
            matchKind: null,
            extractedNewName: null,
            extractedNewRoute: null,
            reason: "order_items is a distinct child line-item table from orders",
          }),
        });
      }
      if (userContent.includes("chat conversation service")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "unresolved",
            matchedCandidateId: "svc_conv",
            similarityPercent: 85,
            matchKind: "similar",
            extractedNewName: null,
            extractedNewRoute: null,
            reason: "ConversationService handles chat conversations",
          }),
        });
      }
      if (userContent.includes("account settings webpage")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "unresolved",
            matchedCandidateId: "page_settings",
            similarityPercent: 88,
            matchKind: "similar",
            extractedNewName: null,
            extractedNewRoute: null,
            reason: "Settings (/settings) already covers account settings",
          }),
        });
      }
      return new AIMessageChunk({
        content: JSON.stringify({
          intent: "unresolved",
          matchedCandidateId: null,
          similarityPercent: 0,
          matchKind: null,
          extractedNewName: null,
          extractedNewRoute: null,
          reason: "",
        }),
      });
    });

    vi.spyOn(builderModel, "bindTools").mockImplementation(() => {
      toolBindingCount += 1;
      return builderModel;
    });
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      capturedBuilderPrompts.push(sys);
      if (sys.includes("already on the canvas") && sys.includes("svc_conv")) {
        return new AIMessageChunk({
          content:
            "A similar service **ConversationService** (`svc_conv`) already exists on the canvas. Would you like to edit the existing `ConversationService` or add a new service?",
        });
      }
      if (sys.includes("already on the canvas") && sys.includes("page_settings")) {
        return new AIMessageChunk({
          content:
            "A similar webpage **Settings** (`/settings`) already exists on the canvas. Would you like to edit `/settings` or add a new page?",
        });
      }
      if (sys.includes("Endpoints & actions") && sys.includes("Server config")) {
        return new AIMessageChunk({
          content:
            "Which endpoints, detailed actions, and server config (port, CORS, framework) should this new service use?",
        });
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_new_entity",
            name: "upsert_database_and_entity",
            args: { label: "order_items", tableName: "order_items" },
          },
        ],
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });
    const state = makeTestState({
      canvasStateContext: [
        "### EXISTING CANVAS NODES (4)",
        "- **WebApp** [id: `webapp_1`, type: `webApp`]",
        "- **Settings** [id: `page_settings`, type: `webPage`]",
        "  route=/settings, isLayout=false, zoneId=private, access=private",
        "- **ConversationService** [id: `svc_conv`, type: `service`]",
        "- **orders** [id: `ent_orders`, type: `entity`]",
        "  table=orders, columns: id(uuid, PK)",
      ].join("\n"),
      requirements: {
        functional: ["Chat & orders app"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });

    // 1. Step 1 < 50%: "add a payments service" vs ConversationService -> 0 Step-2 AI calls, treated immediately as new
    const msgUnrelated = [new HumanMessage("add a payments service")];
    const unrelatedIntent = await nodes.intentIdentifier({ ...state, messages: msgUnrelated }, {});
    expect(unrelatedIntent.directCanvasEdit).toBe(true);
    await nodes.canvasAgent({ ...state, ...unrelatedIntent, messages: msgUnrelated }, {});
    expect(step2MatcherPayloads).toHaveLength(0);
    expect(toolBindingCount).toBe(0);
    expect(capturedBuilderPrompts[0]).toContain("Endpoints & actions");

    // 2. Step 1 >= 50% ("order"), Step 2 AI <= 50% (25%) -> pushes only ent_orders to AI, then proceeds to create new table
    const msgChildEntity = [new HumanMessage("add an order items entitynode")];
    const entityIntent = await nodes.intentIdentifier({ ...state, messages: msgChildEntity }, {});
    expect(entityIntent.directCanvasEdit).toBe(true);
    const entityRes = await nodes.canvasAgent({ ...state, ...entityIntent, messages: msgChildEntity }, {});
    expect(step2MatcherPayloads).toHaveLength(1);
    expect(step2MatcherPayloads[0]!.system).toContain("ent_orders");
    expect(step2MatcherPayloads[0]!.system).not.toContain("svc_conv");
    expect(toolBindingCount).toBe(1);
    expect((entityRes.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_database_and_entity",
    );

    // 3. Step 1 >= 50%, Step 2 AI > 50% (85%) -> asks clarity for ConversationService, then extracts BillingHub
    toolBindingCount = 0;
    const msgSimilarSvc = [new HumanMessage("add a chat conversation service")];
    const svcIntent = await nodes.intentIdentifier({ ...state, messages: msgSimilarSvc }, {});
    const svcRes = await nodes.canvasAgent({ ...state, ...svcIntent, messages: msgSimilarSvc }, {});
    expect(step2MatcherPayloads).toHaveLength(2);
    expect(step2MatcherPayloads[1]!.system).toContain("svc_conv");
    expect(toolBindingCount).toBe(0);
    expect(capturedBuilderPrompts[capturedBuilderPrompts.length - 1]).toContain("ConversationService");

    const freeFormMsgs = [
      ...msgSimilarSvc,
      svcRes.messages[0]!,
      new HumanMessage("create a separate one for BillingHub"),
    ];
    const freeFormIntent = await nodes.intentIdentifier({ ...state, messages: freeFormMsgs }, {});
    expect(freeFormIntent.directCanvasEdit).toBe(true);
    await nodes.canvasAgent({ ...state, ...freeFormIntent, messages: freeFormMsgs }, {});
    expect(toolBindingCount).toBe(0);
    expect(capturedBuilderPrompts[capturedBuilderPrompts.length - 1]).toContain('service "BillingHub"');

    // 4. WebPage 2-step: Step 1 >= 50% ("settings"), Step 2 AI > 50% (88%) -> asks clarity
    const msgPage = [new HumanMessage("add an account settings webpage")];
    const pageIntent = await nodes.intentIdentifier({ ...state, messages: msgPage }, {});
    await nodes.canvasAgent({ ...state, ...pageIntent, messages: msgPage }, {});
    expect(step2MatcherPayloads).toHaveLength(4);
    expect(step2MatcherPayloads[3]!.system).toContain("page_settings");
    expect(toolBindingCount).toBe(0);
    expect(capturedBuilderPrompts[capturedBuilderPrompts.length - 1]).toContain("/settings");
  });

  it("extracts edited LangGraph node IDs and recognizes direct LangGraph edit requests", () => {
    expect(isDirectCanvasComponentEditRequest("edit the langgraph to add a summarizer")).toBe(true);
    expect(isDirectCanvasComponentEditRequest("update langgraph studio with a router step")).toBe(true);

    expect(formatToolCallLog("upsert_langgraph_studio_graph", { nodeId: "lg_1" })).toBe(
      "LangGraph Studio: lg_1",
    );

    expect(
      extractEditedLangGraphNodeId(
        "upsert_langgraph_studio_graph",
        new ToolMessage({ content: JSON.stringify({ ok: true, nodeId: "lg_1" }), tool_call_id: "tc_1" }),
      ),
    ).toBe("lg_1");

    expect(
      extractEditedLangGraphNodeId(
        "upsert_langgraph_agent",
        JSON.stringify({ ok: true, nodeId: "lg_2" }),
      ),
    ).toBe("lg_2");

    expect(
      extractEditedLangGraphNodeId(
        "patch_node_data",
        JSON.stringify({ ok: true, nodeId: "lg_3", nodeType: "langgraph" }),
      ),
    ).toBe("lg_3");

    expect(
      extractEditedLangGraphNodeId(
        "patch_node_data",
        JSON.stringify({ ok: true, nodeId: "svc_1", nodeType: "service" }),
      ),
    ).toBeNull();

    expect(
      extractEditedLangGraphNodeId(
        "upsert_service",
        JSON.stringify({ ok: true, nodeId: "svc_1" }),
      ),
    ).toBeNull();
  });

  it("keeps design-discussion webpage suggestions in discovery/planning instead of jumping to canvasAgent", async () => {
    expect(isAddWebPageRequest("I think we need to have a web page for  /chat/:id")).toBe(false);
    expect(isAddWebPageRequest("add a settings webpage")).toBe(true);

    const routerModel = createStubChatModel();
    const routerSpy = vi.spyOn(routerModel, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          intent: "EDIT_SYSTEM",
          affectsRequirements: false,
          readyForRequirementsSync: false,
          planDecision: "not_applicable",
        }),
      }),
    );

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: routerModel,
    });

    // 1. Active Discovery discussion (requirements pending, empty canvas) -> stays in requirementsAgent
    const discoveryState = makeTestState({
      messages: [
        new HumanMessage("build a realtime chat app"),
        new AIMessage(
          "<!-- DISCOVERY_CARD -->\nWhat pages and access levels do you need?\n<!-- DISCOVERY_DRAFT -->\nPages:\n  private (logged in):\n    - /chat (Chat)\n<!-- /DISCOVERY_DRAFT -->",
        ),
        new HumanMessage("I think we need to have a web page for  /chat/:id"),
      ],
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: DEFAULT_PLAN,
    });
    const discoveryIntent = await nodes.intentIdentifier(discoveryState, {});
    expect(discoveryIntent.directCanvasEdit).toBe(false);
    expect(routeAfterIntent({ ...discoveryState, ...discoveryIntent })).toBe("requirementsAgent");

    // Even explicit "add" phrasing during Discovery on an empty canvas stays in requirementsAgent
    const discoveryAddState = {
      ...discoveryState,
      messages: [
        ...discoveryState.messages.slice(0, 2),
        new HumanMessage("let's also add a /chat/:id web page"),
      ],
    };
    const discoveryAddIntent = await nodes.intentIdentifier(discoveryAddState, {});
    expect(discoveryAddIntent.directCanvasEdit).toBe(false);
    expect(routeAfterIntent({ ...discoveryAddState, ...discoveryAddIntent })).toBe("requirementsAgent");

    // 2. Active Design Spec discussion (plan.status === "proposed", empty canvas, DESIGN_SPEC_CARD shown) -> routes to planAgent
    const designSpecState = makeTestState({
      messages: [
        new AIMessage("<!-- DESIGN_SPEC_CARD -->\n## GraphView Cluster 1\n- /chat"),
        new HumanMessage("I think we need to have a web page for  /chat/:id"),
      ],
      requirements: {
        functional: ["[Page /chat | Chat | private] Chat workspace"],
        nonFunctional: ["Protected / Hybrid"],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: {
        content: "## GraphView Cluster 1\n- /chat",
        status: "proposed",
      },
    });
    const designSpecIntent = await nodes.intentIdentifier(designSpecState, {});
    expect(designSpecIntent.directCanvasEdit).toBe(false);
    expect(designSpecIntent.planDecision).toBe("revise");
    expect(routeAfterIntent({ ...designSpecState, ...designSpecIntent })).toBe("planAgent");
    expect(routerSpy).toHaveBeenCalled();
  });

  it("handles 0 WebAppNodes, multiple WebAppNodes disambiguation, and abstract add requests via clarification", async () => {
    // 1. 0 WebAppNodes + abstract webpage request -> needs_visibility with noWebAppExists=true
    const noAppRes = analyzeWebPageAdditionConversation([
      new HumanMessage("add a webpage"),
    ]);
    expect(noAppRes.status).toBe("needs_visibility");
    if (noAppRes.status === "needs_visibility") {
      expect(noAppRes.noWebAppExists).toBe(true);
      expect(buildWebPageClarificationPrompt({ analysis: noAppRes })).toContain("No `WebAppNode` exists");
    }

    // 2. Abstract public webpage ("add a public webpage") -> needs_page_details instead of ready
    const abstractPublicRes = analyzeWebPageAdditionConversation([
      new HumanMessage("add a public webpage"),
    ]);
    expect(abstractPublicRes.status).toBe("needs_page_details");
    if (abstractPublicRes.status === "needs_page_details") {
      expect(abstractPublicRes.visibility).toBe("public");
      expect(buildWebPageClarificationPrompt({ analysis: abstractPublicRes })).toContain("route");
    }

    // Follow-up giving route + content resolves cleanly to ready
    const detailsPrompt = new AIMessage(
      abstractPublicRes.status === "needs_page_details"
        ? "What route and page name should this webpage have, and what content/UI and actions should it support?"
        : "",
    );
    const afterDetailsRes = analyzeWebPageAdditionConversation([
      new HumanMessage("add a public webpage"),
      detailsPrompt,
      new HumanMessage("/pricing showing subscription plans and a checkout button"),
    ]);
    expect(afterDetailsRes.status).toBe("ready");

    // 3. Multiple WebAppNodes -> asks which WebApp first, then scopes conflict check to selected WebApp
    const multiAppContext = [
      "### EXISTING CANVAS NODES (3)",
      "- **Admin Portal** [id: `webapp_admin`, type: `webApp`]",
      "  port=3000, appSlug=admin-portal",
      "- **Customer Store** [id: `webapp_store`, type: `webApp`]",
      "  port=3002, appSlug=customer-store",
      "- **Settings** [id: `page_admin_settings`, type: `webPage`]",
      "  route=/settings, zoneId=private, access=private",
      "",
      "### EXISTING CONNECTIONS (1)",
      "- [e_1] `webapp_admin` (private-in) --[`connection`]--> `page_admin_settings` (page-in)",
    ].join("\n");

    const multiAppTurn1 = analyzeWebPageAdditionConversation(
      [new HumanMessage("add a public /settings webpage")],
      multiAppContext,
    );
    expect(multiAppTurn1.status).toBe("needs_webapp_selection");
    if (multiAppTurn1.status === "needs_webapp_selection") {
      expect(multiAppTurn1.webApps).toHaveLength(2);
      const promptText = buildWebPageClarificationPrompt({
        analysis: multiAppTurn1,
        canvasStateContext: multiAppContext,
      });
      expect(promptText).toContain("Admin Portal");
      expect(promptText).toContain("Customer Store");
    }

    const appAskMsg = new AIMessage(
      "Which WebApp should this webpage be added to? (**Admin Portal** or **Customer Store**)",
    );
    // Picking Customer Store avoids false /settings conflict from Admin Portal and resolves ready
    const pickedStore = analyzeWebPageAdditionConversation(
      [
        new HumanMessage("add a public /settings webpage"),
        appAskMsg,
        new HumanMessage("Customer Store"),
      ],
      multiAppContext,
    );
    expect(pickedStore.status).toBe("ready");
    if (pickedStore.status === "ready") {
      expect(pickedStore.targetWebApp?.id).toBe("webapp_store");
    }

    // Picking Admin Portal detects /settings already exists on Admin Portal
    const pickedAdmin = analyzeWebPageAdditionConversation(
      [
        new HumanMessage("add a public /settings webpage"),
        appAskMsg,
        new HumanMessage("Admin Portal"),
      ],
      multiAppContext,
    );
    expect(pickedAdmin.status).toBe("existing_page_conflict");

    // 4. Abstract entity / node requests also jump to clarification
    expect(
      analyzeDirectComponentConflict([new HumanMessage("add a table")]).status,
    ).toBe("needs_component_details");
    expect(
      analyzeDirectComponentConflict([new HumanMessage("add a langgraph agent")]).status,
    ).toBe("needs_component_details");
  });

  it("supports asking about and configuring WebApp section layouts and layout actions/events", async () => {
    const discoveryPrompt = buildArchitecturePlanPrompt;
    expect(discoveryPrompt).toBeTypeOf("function");

    // 1. WebPage clarification includes optional section layout + layout actions question when none exist
    const pageAsk = analyzeWebPageAdditionConversation([new HumanMessage("add a webpage")]);
    expect(pageAsk.status).toBe("needs_visibility");
    if (pageAsk.status === "needs_visibility") {
      const promptText = buildWebPageClarificationPrompt({ analysis: pageAsk });
      expect(promptText.toLowerCase()).toContain("section layout");
    }

    // 2. Abstract section layout request ("add a section layout") jumps to clarification
    expect(isAddZoneLayoutRequest("add a section layout")).toBe(true);
    expect(isAddZoneLayoutRequest("add an onMount action to the private layout")).toBe(false);

    const abstractLayout = analyzeZoneLayoutAdditionConversation([
      new HumanMessage("add a section layout"),
    ]);
    expect(abstractLayout.status).toBe("needs_layout_details");
    if (abstractLayout.status === "needs_layout_details") {
      const prompt = buildZoneLayoutClarificationPrompt({ analysis: abstractLayout });
      expect(prompt).toContain("Topbar");
      expect(prompt).toContain("Sidebar");
      expect(prompt).toContain("actions/events");
    }

    // 3. Follow-up choosing private zone + sidebar + signOut action resolves to ready_layout
    const layoutFollowUp = analyzeZoneLayoutAdditionConversation([
      new HumanMessage("add a section layout"),
      new AIMessage(
        "Which zone/section should this layout wrap, and should it use a Topbar or Sidebar with any layout actions/events?",
      ),
      new HumanMessage("Private section with sidebar and a Sign Out button action"),
    ]);
    expect(layoutFollowUp.status).toBe("ready_layout");
    if (layoutFollowUp.status === "ready_layout") {
      expect(layoutFollowUp.targetZoneId).toBe("private");
      expect(layoutFollowUp.isProtectedZone).toBe(true);
      expect(layoutFollowUp.layoutNavVariant).toBe("sidebar");
    }

    // 4. Existing layout in zone triggers existing_layout_conflict unless updating
    const canvasWithPrivateLayout = [
      "### EXISTING CANVAS NODES (2)",
      "- **Web App** [id: `webapp_1`, type: `webApp`]",
      '  zones: public(handle="public-in", access=public); private(handle="private-in", access=protected, hasLayout)',
      "- **layout** [id: `page_layout_priv`, type: `webPage`]",
      "  route=layout, isLayout=true, zoneId=private, access=private",
    ].join("\n");

    const conflictLayout = analyzeZoneLayoutAdditionConversation(
      [new HumanMessage("add a private section layout")],
      canvasWithPrivateLayout,
    );
    expect(conflictLayout.status).toBe("existing_layout_conflict");

    // 5. Adding an action/event onto an existing layout routes directly to canvasAgent
    const routerModel = createStubChatModel();
    const nodes = createAgentNodes(routerModel);
    const layoutActionState = makeTestState({
      canvasStateContext: canvasWithPrivateLayout,
      messages: [new HumanMessage("add an onMount fetchProfile action to the private layout")],
      requirements: {
        functional: ["[Page /dashboard | Dashboard | private] Dashboard"],
        nonFunctional: ["Protected / Hybrid"],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "## App", status: "edges_built" },
    });
    const layoutActionIntent = await nodes.intentIdentifier(layoutActionState, {});
    expect(layoutActionIntent.directCanvasEdit).toBe(true);
    expect(routeAfterIntent({ ...layoutActionState, ...layoutActionIntent })).toBe("canvasAgent");
  });

  it("does not force confirmed specs with plan.status=none into planAgent for req updates, feature builds, or questions", async () => {
    const existingCanvasContext = [
      "### EXISTING CANVAS NODES (10)",
      "- **Main API** [id: `svc_api`, type: `serviceNode`]",
      "- **Web App** [id: `webapp_1`, type: `webApp`]",
    ].join("\n");
    const confirmedReqs = {
      functional: [
        "[Page / | Home | public] Landing page",
        "[Page /chat | Chat | private] Chat workspace",
      ],
      nonFunctional: ["BetterAuth v1.6 email/password + Google OAuth", "PostgreSQL 16.x"],
      assumptions: ["MVP scale"],
      status: "confirmed" as const,
    };

    // 1. User says something is missing in req (even with a new feature) -> preserves specs, resets to pending, routes to requirementsAgent
    const reqGapModel = createStubChatModel();
    const reqGapNodes = createAgentNodes(reqGapModel);
    const reqGapState = makeTestState({
      canvasStateContext: existingCanvasContext,
      messages: [
        new HumanMessage(
          "bro help us build a simple ai agent... i think we need a /chat/[id] page which is missing in req",
        ),
      ],
      requirements: confirmedReqs,
      implementationPlan: { content: "", status: "none" },
    });
    const reqGapUpdate = await reqGapNodes.intentIdentifier(reqGapState, {});
    expect(reqGapUpdate.requirements?.status).toBe("pending");
    expect(reqGapUpdate.requirements?.functional).toEqual(confirmedReqs.functional);
    expect(reqGapUpdate.readyForRequirementsSync).toBe(false);
    expect(routeAfterIntent({ ...reqGapState, ...reqGapUpdate })).toBe("requirementsAgent");

    // 2. User asks to build a component/feature on existing populated canvas -> routes to canvasAgent (not planAgent)
    const buildFeatureModel = createStubChatModel();
    const buildFeatureNodes = createAgentNodes(buildFeatureModel);
    const buildFeatureState = makeTestState({
      canvasStateContext: existingCanvasContext,
      messages: [new HumanMessage("bro help us build a simple ai agent")],
      requirements: confirmedReqs,
      implementationPlan: { content: "", status: "none" },
    });
    const buildFeatureUpdate = await buildFeatureNodes.intentIdentifier(buildFeatureState, {});
    expect(buildFeatureUpdate.directCanvasEdit).toBe(true);
    expect(routeAfterIntent({ ...buildFeatureState, ...buildFeatureUpdate })).toBe("canvasAgent");

    // 3. Even if LLM wrongly guesses CREATE_SYSTEM for an unprompted command/question with plan.status=none, never dump Design Spec
    const fallbackMockLlm = createStubChatModel();
    vi.spyOn(fallbackMockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          intent: "CREATE_SYSTEM",
          affectsRequirements: false,
          readyForRequirementsSync: false,
          planDecision: "not_applicable",
        }),
      }),
    );
    const fallbackNodes = createAgentNodes(fallbackMockLlm);

    const questionState = makeTestState({
      canvasStateContext: existingCanvasContext,
      messages: [new HumanMessage("what auth provider are we using?")],
      requirements: confirmedReqs,
      implementationPlan: { content: "", status: "none" },
    });
    const questionUpdate = await fallbackNodes.intentIdentifier(questionState, {});
    expect(routeAfterIntent({ ...questionState, ...questionUpdate })).toBe("chatAgent");

    const stripeState = makeTestState({
      canvasStateContext: existingCanvasContext,
      messages: [new HumanMessage("let's support stripe subscriptions")],
      requirements: confirmedReqs,
      implementationPlan: { content: "", status: "none" },
    });
    const stripeUpdate = await fallbackNodes.intentIdentifier(stripeState, {});
    expect(routeAfterIntent({ ...stripeState, ...stripeUpdate })).toBe("canvasAgent");

    // 4. Explicit request to design the system still routes to planAgent
    const explicitDesignState = makeTestState({
      canvasStateContext: "",
      messages: [new HumanMessage("Proceed to 2. Design and generate the design spec")],
      requirements: confirmedReqs,
      implementationPlan: { content: "", status: "none" },
    });
    const explicitDesignUpdate = await fallbackNodes.intentIdentifier(explicitDesignState, {});
    expect(routeAfterIntent({ ...explicitDesignState, ...explicitDesignUpdate })).toBe("planAgent");
  });

  it("stays in requirementsAgent when editing/clarifying open Discovery Card in chat even on populated canvas", async () => {
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          intent: "EDIT_SYSTEM",
          affectsRequirements: true,
          readyForRequirementsSync: true,
          planDecision: "not_applicable",
        }),
      }),
    );

    const nodes = createAgentNodes(mockLlm);
    const existingCanvasContext = [
      "### EXISTING CANVAS NODES (10)",
      "- **Main API** [id: `svc_api`, type: `serviceNode`]",
      "- **Web App** [id: `webapp_1`, type: `webApp`]",
    ].join("\n");

    const openDiscoveryMessages = [
      new HumanMessage("bro help us build a simple ai agent... i think we need a /chat/[id] page which is missing in req"),
      new AIMessage(
        "<!-- DISCOVERY_CARD -->\nWhat should /chat/[id] do?\n<!-- DISCOVERY_DRAFT -->\nPages:\n  private (logged in):\n    - /chat (Chat)\n      - New chat\n<!-- /DISCOVERY_DRAFT -->",
      ),
      new HumanMessage(
        "bro /chat is for blank/new chats /chat/:id is for chat history of that session... hope you are aware of chatGPT claude",
      ),
    ];

    const state = makeTestState({
      canvasStateContext: existingCanvasContext,
      messages: openDiscoveryMessages,
      requirements: {
        functional: ["[Page /chat | Chat | private] Chat workspace"],
        nonFunctional: ["Protected / Hybrid", "BetterAuth: Email/Password"],
        assumptions: [],
        status: "pending",
      },
      implementationPlan: { content: "", status: "none" },
    });

    const update = await nodes.intentIdentifier(state, {});
    expect(update.directCanvasEdit).toBe(false);
    expect(update.readyForRequirementsSync).toBe(false);
    expect(routeAfterIntent({ ...state, ...update })).toBe("requirementsAgent");

    // Explicit "confirm requirements" still proceeds to syncRequirements -> planAgent
    const confirmState = {
      ...state,
      messages: [
        ...openDiscoveryMessages.slice(0, 2),
        new HumanMessage("confirm requirements"),
      ],
    };
    const confirmUpdate = await nodes.intentIdentifier(confirmState, {});
    expect(confirmUpdate.readyForRequirementsSync).toBe(true);
    expect(routeAfterIntent({ ...confirmState, ...confirmUpdate })).toBe("syncRequirements");
  });

  it("verifyAgent filters placeholder 'None' gaps and reports trailing tool failures without claiming stage completion in directCanvasEdit mode", async () => {
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          passed: false,
          missingItems: ["None"],
          summary: "The requested functionality has been implemented.",
        }),
      }),
    );

    const nodes = createAgentNodes(mockLlm);

    // 1. Placeholder ["None"] with no audit warnings or tool failures resolves cleanly (no "Remaining gaps: None")
    const cleanRes = await nodes.verifyAgent(
      makeTestState({
        messages: [new HumanMessage("Check the demo page")],
        directCanvasEdit: true,
        verifyRetries: 2,
      }),
      {},
    );
    expect(cleanRes.verificationResult.passed).toBe(true);
    expect(cleanRes.verificationResult.missingItems).toEqual([]);

    // 2. Trailing tool failure in directCanvasEdit reports concrete failure without "did not mark this stage complete"
    const toolFailRes = await nodes.verifyAgent(
      makeTestState({
        messages: [
          new HumanMessage("on the demopage add a button"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "tc_err", name: "connect_graph_nodes", args: {} }],
          }),
          new ToolMessage({
            content: JSON.stringify({ ok: false, message: "Cannot connect: missing node (endpoint-in-ep-1)." }),
            tool_call_id: "tc_err",
            name: "connect_graph_nodes",
          }),
        ],
        directCanvasEdit: true,
        verifyRetries: 2,
      }),
      {},
    );
    expect(toolFailRes.verificationResult.passed).toBe(false);
    expect(toolFailRes.verificationResult.missingItems[0]).toContain("connect_graph_nodes");
    const failText = String(toolFailRes.messages[0]?.content ?? "");
    expect(failText).not.toContain("did not mark this stage complete");
    expect(failText).not.toContain("- None");
  });

  it("routes directCanvasEdit failed repair without tool calls to verifyAgent and emits immediate gap report", async () => {
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          passed: false,
          missingItems: ["Button and action missing on demo-page"],
          summary: "The Check Health button was not added to demo-page.",
        }),
      }),
    );

    const repairState = makeTestState({
      messages: [
        new HumanMessage("on the demopage add a button"),
        new AIMessage(""),
      ],
      directCanvasEdit: true,
      planMode: false,
      verifyRetries: 1,
      verificationResult: {
        passed: false,
        canRetry: true,
        missingItems: ["Button and action missing on demo-page"],
        auditWarnings: [],
        summary: "Missing button on demo-page.",
      },
    });

    expect(shouldContinue(repairState)).toBe("verifyAgent");

    const nodes = createAgentNodes(mockLlm);
    const verifyRes = await nodes.verifyAgent(repairState, {});
    expect(verifyRes.verificationResult.passed).toBe(false);
    expect(verifyRes.verificationResult.canRetry).toBe(false);
    expect(String(verifyRes.messages[0]?.content ?? "")).toContain(
      "Button and action missing on demo-page",
    );
  });

  it("recovers in invokeWithToolsRecovery when Ollama throws 500 invalid arguments / unexpected end of JSON input and steers to add_web_page_action", async () => {
    const mockLlm = createStubChatModel();
    let callCount = 0;
    const boundToolSets: string[][] = [];
    vi.spyOn(mockLlm, "bindTools").mockImplementation((tools) => {
      boundToolSets.push(
        Array.isArray(tools)
          ? tools
            .map((t) => ("name" in t && typeof t.name === "string" ? t.name : ""))
            .filter(Boolean)
          : [],
      );
      return mockLlm;
    });
    vi.spyOn(mockLlm, "invoke").mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        throw new Error(
          '500 invalid arguments in call to tool "upsert_web_page_section": unexpected end of JSON input\nrepair failed to produce valid JSON arguments',
        );
      }
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "tc_recovered",
            name: "add_web_page_action",
            args: {
              webPageNodeId: "page-1",
              actionName: "checkHealth",
              buttonLabel: "Check Health",
              method: "GET",
              route: "/health",
            },
          },
        ],
      });
    });

    const res = await invokeWithToolsRecovery(
      mockLlm,
      allTools,
      [new HumanMessage("on demopage add a check health button")],
      {},
    );
    expect(callCount).toBe(2);
    expect(boundToolSets[1]).toContain("add_web_page_action");
    expect(boundToolSets[1]).not.toContain("upsert_web_page_section");
    expect(isAIMessage(res) ? res.tool_calls?.[0]?.name : undefined).toBe(
      "add_web_page_action",
    );
  });

  it("routes error-fix requests like 'can you fix it?' to EDIT_SYSTEM (directCanvasEdit) instead of tool-less chatAgent", async () => {
    const errorCanvas =
      '### DETECTED PIPELINE / STEP ERRORS (1)\n- **Demo Service** `POST /conversations/ai` (id=`ep-new-ai-conversation`) step "Invoke AI Agent": Session thread_id source is not configured.\n\n### EXISTING CANVAS NODES (1)\n- **Demo Service** [id: `svc-1`, type: `service`]';

    expect(
      isCanvasErrorFixRequest(
        "can you fix it?",
        "Yes, I see one detected pipeline error: Session thread_id source is not configured.",
        errorCanvas,
        true,
      ),
    ).toBe(true);
    expect(isCanvasErrorFixRequest("fix the thread_id mapping error", "", errorCanvas, true)).toBe(
      true,
    );
    expect(isCanvasErrorFixRequest("do you see the errors?", "", errorCanvas, true)).toBe(false);

    const mockLlm = createStubChatModel();
    const invokeSpy = vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({ content: '{"intent":"CHAT"}' }),
    );
    const { intentIdentifier } = createAgentNodes(mockLlm);

    // 1. Plan Mode ON: "can you fix it?" bypasses LLM CHAT and routes directly to canvasAgent
    const planModeRes = await intentIdentifier(
      makeTestState({
        planMode: true,
        canvasStateContext: errorCanvas,
        messages: [
          new HumanMessage("do you see the errors?"),
          new AIMessage("Yes, I see one detected pipeline error: Session thread_id source is not configured."),
          new HumanMessage("can you fix it?"),
        ],
      }),
      {},
    );
    expect(planModeRes.intent).toBe("EDIT_SYSTEM");
    expect(planModeRes.directCanvasEdit).toBe(true);
    expect(invokeSpy).not.toHaveBeenCalled();

    // 2. Plan Mode OFF: "can you fix it?" also routes directly to EDIT_SYSTEM
    const directModeRes = await intentIdentifier(
      makeTestState({
        planMode: false,
        canvasStateContext: errorCanvas,
        messages: [
          new HumanMessage("do you see the errors?"),
          new AIMessage("Yes, I see one detected pipeline error: Session thread_id source is not configured."),
          new HumanMessage("can you fix it?"),
        ],
      }),
      {},
    );
    expect(directModeRes.intent).toBe("EDIT_SYSTEM");
    expect(directModeRes.directCanvasEdit).toBe(true);
    expect(invokeSpy).not.toHaveBeenCalled();
  });

  it("proposes options for ambiguous error fixes, routes confirmations back to EDIT_SYSTEM, and auto-executes unambiguous/explicit fixes", async () => {
    const ambiguousErrorCanvas = `
### DETECTED PIPELINE / STEP ERRORS (1)
- **Demo Service** (serviceNodeId=\`svc-demo\`, endpointId=\`ep-new-ai-conversation\`) \`POST /conversations/ai\` step "Invoke AI Agent": Session thread_id source is not configured.

### EXISTING CANVAS NODES (2)
- **Demo Service** [id: \`svc-demo\`, type: \`service\`] (100, 100)
  endpoints: POST /conversations/ai(id="ep-new-ai-conversation", steps=1, body=[message], pipeline=[1:langgraph_invoke:Invoke AI Agent(target=lg-1)], stepErrors=[Invoke AI Agent(Session thread_id source is not configured.)])
`;

    // 1. Ambiguous open-ended request ("can you fix it?") needs clarification
    const ambiguousRes = analyzeErrorFixRequest(
      [
        new HumanMessage("do you see the errors?"),
        new AIMessage("Yes, Session thread_id source is not configured."),
        new HumanMessage("can you fix it?"),
      ],
      ambiguousErrorCanvas,
    );
    expect(ambiguousRes.status).toBe("needs_clarification");

    const clarificationLlm = createStubChatModel();
    const clarifyInvokeSpy = vi
      .spyOn(clarificationLlm, "invoke")
      .mockResolvedValue(
        new AIMessageChunk({
          content:
            'I found an unconfigured `thread_id` source on **POST /conversations/ai** ("Invoke AI Agent").\n\n1. Add `thread_id` to Request Body (`body.thread_id`) **(Recommended)**\n2. Add `x-thread-id` Header (`headers.x-thread-id`)\n3. Add `/:threadId` Path Parameter (`params.threadId`)\n\nWhich option should I apply?\n<!-- ERROR_FIX_OPTIONS -->',
        }),
      );
    const bindToolsSpy = vi.spyOn(clarificationLlm, "bindTools");
    const { canvasAgent, intentIdentifier } = createAgentNodes(clarificationLlm);

    const clarifyTurn = await canvasAgent(
      makeTestState({
        directCanvasEdit: true,
        canvasStateContext: ambiguousErrorCanvas,
        messages: [new HumanMessage("can you fix it?")],
      }),
      {},
    );
    expect(clarifyInvokeSpy).toHaveBeenCalledTimes(1);
    expect(bindToolsSpy).not.toHaveBeenCalled();
    expect(String(clarifyTurn.messages?.[0]?.content || "")).toContain("Recommended");

    // 2. User reply ("1" or "yes") routes to EDIT_SYSTEM (not plan approval / CHAT) and enters ready_to_fix
    const prevOptionsText = String(clarifyTurn.messages?.[0]?.content || "");
    expect(isErrorFixClarificationFollowUp("1", prevOptionsText)).toBe(true);
    expect(isErrorFixClarificationFollowUp("yes, apply recommended", prevOptionsText)).toBe(true);
    expect(isErrorFixClarificationFollowUp("use headers.x-thread-id", prevOptionsText)).toBe(true);

    const followUpIntentPlanOn = await intentIdentifier(
      makeTestState({
        planMode: true,
        implementationPlan: { ...DEFAULT_PLAN, status: "proposed", content: "Architecture plan" },
        canvasStateContext: ambiguousErrorCanvas,
        messages: [
          new HumanMessage("can you fix it?"),
          new AIMessage(prevOptionsText),
          new HumanMessage("yes"),
        ],
      }),
      {},
    );
    expect(followUpIntentPlanOn.intent).toBe("EDIT_SYSTEM");
    expect(followUpIntentPlanOn.directCanvasEdit).toBe(true);
    expect(followUpIntentPlanOn.planDecision).toBe("not_applicable");

    const readyAfterChoice = analyzeErrorFixRequest(
      [
        new HumanMessage("can you fix it?"),
        new AIMessage(prevOptionsText),
        new HumanMessage("1"),
      ],
      ambiguousErrorCanvas,
    );
    expect(readyAfterChoice.status).toBe("ready_to_fix");

    // 3. Explicit choice or unambiguous contract match executes immediately via tools
    const explicitChoice = analyzeErrorFixRequest(
      [new HumanMessage("fix it using body.thread_id")],
      ambiguousErrorCanvas,
    );
    expect(explicitChoice.status).toBe("ready_to_fix");

    const unambiguousCanvas = ambiguousErrorCanvas.replace(
      "body=[message]",
      "params=[threadId], body=[message]",
    );
    const unambiguousRes = analyzeErrorFixRequest(
      [new HumanMessage("can you fix it?")],
      unambiguousCanvas,
    );
    expect(unambiguousRes.status).toBe("ready_to_fix");

    const execLlm = createStubChatModel();
    const execBindSpy = vi.spyOn(execLlm, "bindTools").mockReturnValue(execLlm);
    vi.spyOn(execLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "call_fix_1",
            name: "upsert_service_endpoint",
            args: {
              serviceNodeId: "svc-demo",
              endpointId: "ep-new-ai-conversation",
              method: "POST",
              route: "/conversations/ai",
            },
          },
        ],
      }),
    );
    const { canvasAgent: execCanvasAgent } = createAgentNodes(execLlm);
    const execRes = await execCanvasAgent(
      makeTestState({
        directCanvasEdit: true,
        canvasStateContext: unambiguousCanvas,
        messages: [new HumanMessage("can you fix it?")],
      }),
      {},
    );
    expect(execBindSpy).toHaveBeenCalledTimes(1);
    expect((execRes.messages?.[0] as AIMessage | undefined)?.tool_calls?.[0]?.name).toBe(
      "upsert_service_endpoint",
    );
  });

  it("resolves serviceNodeId automatically in upsert_endpoint_pipeline_steps and upsert_service_endpoint when omitted or aliased", async () => {
    vi.mocked(fetchCanvasElements).mockResolvedValueOnce({
      rawNodes: [
        {
          nodeId: "svc-demo",
          type: "service",
          position: { x: 100, y: 100 },
          data: { label: "Demo Service", techStack: "express", port: "3001" },
        },
      ],
      rawEdges: [],
      endpoints: [
        {
          id: "ep-new-ai-conversation",
          nodeId: "svc-demo",
          name: "/conversations/ai",
          type: "POST",
          requestBody: {
            id: "req_1",
            fields: [
              { id: "f1", name: "message", type: "string", required: true },
              { id: "f2", name: "thread_id", type: "string", required: true },
            ],
          },
          pipelineSteps: [],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    const stepsResultRaw = await upsertEndpointPipelineStepsTool.invoke(
      {
        endpointId: "ep-new-ai-conversation",
        method: "POST",
        route: "/conversations/ai",
        pipelineSteps: [
          {
            type: "langgraph_invoke",
            name: "Invoke AI Agent",
            langGraphThreadIdSource: "body.thread_id",
            langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
          },
        ],
      } as unknown as Parameters<typeof upsertEndpointPipelineStepsTool.invoke>[0],
      {
        configurable: {
          state: makeTestState({ projectId: "proj-1", convexUrl: "https://example.convex.cloud" }),
        },
      },
    );
    const stepsResult = JSON.parse(String(stepsResultRaw));
    expect(stepsResult.ok).toBe(true);
    expect(stepsResult.serviceNodeId).toBe("svc-demo");
    expect(stepsResult.endpointId).toBe("ep-new-ai-conversation");

    vi.mocked(fetchCanvasElements).mockResolvedValueOnce({
      rawNodes: [
        {
          nodeId: "svc-demo",
          type: "service",
          position: { x: 100, y: 100 },
          data: { label: "Demo Service", techStack: "express", port: "3001" },
        },
      ],
      rawEdges: [],
      endpoints: [
        {
          id: "ep-new-ai-conversation",
          nodeId: "svc-demo",
          name: "/conversations/ai",
          type: "POST",
          pipelineSteps: [],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    const epResultRaw = await upsertServiceEndpointTool.invoke(
      {
        endpointId: "ep-new-ai-conversation",
        requestBodyFields: [
          "message:string",
          { fieldName: "thread_id", type: "string", required: true },
        ],
      } as unknown as Parameters<typeof upsertServiceEndpointTool.invoke>[0],
      {
        configurable: {
          state: makeTestState({ projectId: "proj-1", convexUrl: "https://example.convex.cloud" }),
        },
      },
    );
    const epResult = JSON.parse(String(epResultRaw));
    expect(epResult.ok).toBe(true);
    expect(epResult.serviceNodeId).toBe("svc-demo");
    expect(epResult.endpointId).toBe("ep-new-ai-conversation");
    expect(epResult.method).toBe("POST");
    expect(epResult.route).toBe("/conversations/ai");
  });

  it("does not trigger webpage conflict clarification on action-addition follow-ups for @demo-page", () => {
    const canvasCtx = [
      "### EXISTING CANVAS NODES (2)",
      "- **WebApp** [id: `webapp_1`, type: `webApp`]",
      '  zones: public(handle="public-in", access=public)',
      "- **demo-page** [id: `page_demo`, type: `webPage`]",
      "  route=/demo-page, isLayout=false, zoneId=public, access=public, renderMode=client",
    ].join("\n");

    expect(isAddWebPageRequest("add a new action on @demo-page")).toBe(false);

    const messages: BaseMessage[] = [
      new HumanMessage("add a new action on @demo-page"),
      new AIMessage(
        "What action would you like to add to the demo-page? Please specify the action name, HTTP method, and route, and which section it should be added to.",
      ),
      new HumanMessage("simple action to test"),
    ];

    const analysis = analyzeWebPageAdditionConversation(messages, canvasCtx);
    expect(analysis.status).toBe("not_applicable");

    const numberedDetailsFollowUp: BaseMessage[] = [
      new HumanMessage("add a new action on \n\n@demo-page"),
      new AIMessage(
        'Please specify the details for the new action you want to add to the demo-page. I need the following information:1.Action Name: What should the action be called?2.Method: (e.g., GET, POST, PUT, DELETE)3.Route/Endpoint: Where should this action call (e.g., /api/data)?4.Target Service Endpoint: Which service endpoint should this action call (if it\'s an API call)?5.Section: Which section on the page should this action reside in (e.g., "Main Content")?',
      ),
      new HumanMessage("demo action"),
    ];
    expect(
      analyzeWebPageAdditionConversation(numberedDetailsFollowUp, canvasCtx, [
        { kind: "node", id: "page_demo", name: "demo-page", nodeType: "webPage" },
        { kind: "node", id: "svc_1", name: "Orders Service", nodeType: "service" },
      ]).status,
    ).toBe("not_applicable");

    // Even when phrased like an add-webpage request on the @-referenced page with multiple refs, never re-ask confirmation
    const directUpdateViaRef = analyzeWebPageAdditionConversation(
      [new HumanMessage("add demo-page page")],
      canvasCtx,
      [
        { kind: "node", id: "page_demo", name: "demo-page", nodeType: "webPage" },
        { kind: "node", id: "svc_1", name: "Orders Service", nodeType: "service" },
      ],
    );
    expect(directUpdateViaRef.status).toBe("ready");
    if (directUpdateViaRef.status === "ready") {
      expect(directUpdateViaRef.mode).toBe("update_existing");
      expect(directUpdateViaRef.existingPage?.id).toBe("page_demo");
    }

    const svcCanvasCtx = [
      "### EXISTING CANVAS NODES (1)",
      "- **Orders Service** [id: `svc_1`, type: `service`]",
      "  techStack=express, port=3001",
    ].join("\n");
    const directSvcRef = analyzeDirectComponentConflict(
      [new HumanMessage("add orders service")],
      svcCanvasCtx,
      [
        { kind: "node", id: "page_demo", name: "demo-page", nodeType: "webPage" },
        { kind: "node", id: "svc_1", name: "Orders Service", nodeType: "service" },
      ],
    );
    expect(directSvcRef.status).toBe("update_existing");
    if (directSvcRef.status === "update_existing") {
      expect(directSvcRef.existingId).toBe("svc_1");
    }

    // Message intent matters: creating a separate page/service "like" or "based on" a reference does NOT force update_existing
    const separatePageFromRef = analyzeWebPageAdditionConversation(
      [new HumanMessage("add a new /demo-page-v2 page based on @demo-page")],
      canvasCtx,
      [{ kind: "node", id: "page_demo", name: "demo-page", nodeType: "webPage" }],
    );
    expect(separatePageFromRef.status).toBe("needs_visibility");

    const separateSvcFromRef = analyzeDirectComponentConflict(
      [new HumanMessage("add a new service like @Orders Service")],
      svcCanvasCtx,
      [{ kind: "node", id: "svc_1", name: "Orders Service", nodeType: "service" }],
    );
    expect(separateSvcFromRef.status).not.toBe("update_existing");
  });

  it("compacts oversized tool error context and recovers from context-length 400 errors", async () => {
    const routerModel = new ChatOpenAICompletions({
      model: "openai/gpt-oss-20b",
      apiKey: "test-key",
    });
    const builderModel = new ChatOpenAICompletions({
      model: "openai/gpt-oss-20b",
      apiKey: "test-key",
    });

    const boundPrompts: string[] = [];
    let callCount = 0;
    vi.spyOn(builderModel, "bindTools").mockImplementation(() => builderModel);
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      callCount += 1;
      const msgs = extractMessagesArray(input);
      boundPrompts.push(msgs.map((m) => String(m.content ?? "")).join("\n---\n"));
      if (callCount === 1) {
        throw new Error(
          "Internal Server Error: 400 the prompt is longer than the context length currently available to the model",
        );
      }
      return new AIMessageChunk({ content: "Recovered cleanly after compacting prompt." });
    });

    const hugeError = `Convex patchNodeData failed: ${"x".repeat(4000)}`;
    const recovered = await invokeWithToolsRecovery(
      builderModel,
      [upsertServiceEndpointTool, upsertEndpointPipelineStepsTool],
      [
        new AIMessage({ content: `Current Canvas State:\n${"y".repeat(7000)}` }),
        new HumanMessage("add a new action on @demo-page"),
        new AIMessage({
          content: "",
          tool_calls: [{ id: "tc_1", name: "upsert_web_page_section", args: {} }],
        }),
        new ToolMessage({
          content: hugeError,
          tool_call_id: "tc_1",
          name: "upsert_web_page_section",
          status: "error",
        }),
      ],
    );

    expect(callCount).toBe(2);
    expect(String(recovered.content)).toContain("Recovered cleanly");
    expect(boundPrompts[1]!.length).toBeLessThan(boundPrompts[0]!.length);

    // Also verify reflectAgent does not duplicate Current Canvas State and truncates recentToolOutput
    const reflectCapturedPrompts: string[] = [];
    vi.spyOn(builderModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      reflectCapturedPrompts.push(msgs.map((m) => String(m.content ?? "")).join("\n===\n"));
      return new AIMessageChunk({ content: "Summary complete." });
    });

    const { reflectAgent } = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    await reflectAgent(
      makeTestState({
        directCanvasEdit: true,
        messages: [
          new HumanMessage("add a new action on @demo-page"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "tc_err", name: "upsert_web_page_section", args: {} }],
          }),
          new ToolMessage({
            content: hugeError,
            tool_call_id: "tc_err",
            name: "upsert_web_page_section",
            status: "error",
          }),
        ],
      }),
      {},
    );

    const promptText = reflectCapturedPrompts[0] ?? "";
    const canvasMatches = promptText.match(/Current Canvas State:/g) ?? [];
    expect(canvasMatches).toHaveLength(1);
    expect(promptText).toContain("... [truncated]");
  });

  it("verifyAgent deterministically fails when remove_graph_element deleted a parent node for a targeted sub-item even if verifier LLM claims passed", async () => {
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          passed: true,
          missingItems: [],
          summary: "The specific action requested for deletion is not found in the provided canvas state.",
        }),
      }),
    );

    const nodes = createAgentNodes(mockLlm);
    const res = await nodes.verifyAgent(
      makeTestState({
        directCanvasEdit: true,
        planMode: false,
        referencedEntities: [
          {
            kind: "subItem",
            subKind: "sectionAction",
            id: "act_demo",
            name: "demo-action",
            path: "demo-page > Main Content > Actions > demo-action",
            parentNodeId: "page_demo",
            parentNodeName: "demo-page",
            parentNodeType: "webPage",
            ancestorIds: ["sec_main"],
          },
        ],
        messages: [
          new HumanMessage("delete the action @demo-page:Sections:Main-Content:Actions:demo-action"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "tc_del", name: "remove_graph_element", args: { nodeId: "page_demo" } }],
          }),
          new ToolMessage({
            content: JSON.stringify({ ok: true, removedNodeId: "page_demo", removedEdgeCount: 1 }),
            tool_call_id: "tc_del",
            name: "remove_graph_element",
          }),
        ],
      }),
      {},
    );

    expect(res.verificationResult.passed).toBe(false);
    expect(res.verificationResult.canRetry).toBe(false);
    expect(res.verificationResult.missingItems.some((m) => m.includes("page_demo"))).toBe(true);
    expect(String(res.messages[0]?.content ?? "")).toContain("Verification failed: a parent node was deleted");
  });

  it("canonicalizeRequirementsPayload and syncRequirements normalize bracketed pages missing the Page keyword", async () => {
    const direct = canonicalizeRequirementsPayload({
      functional: [
        "[ / | Landing Page | public ] Should be able to display a hero overview",
        "[Page /app | Core App | private] [ /dashboard | Dashboard | private ] Should be able to view KPIs",
      ],
      nonFunctional: ["Protected / Hybrid", "Protected / Hybrid"],
      assumptions: ["  Uses BetterAuth  "],
    });
    expect(direct.functional).toEqual([
      "[Page / | Landing Page | public] Should be able to display a hero overview",
      "[Page /dashboard | Dashboard | private] Should be able to view KPIs",
    ]);
    expect(direct.nonFunctional).toEqual(["Protected / Hybrid"]);
    expect(direct.assumptions).toEqual(["Uses BetterAuth"]);

    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: `<think>formatting json</think>\n${JSON.stringify({
          functional: [
            "[ / | Landing Page | public ] Hero overview",
            "[ /login | Sign In | public ] Sign in form",
            "[ /dashboard | Dashboard | private ] Manage items",
          ],
          nonFunctional: ["Protected / Hybrid", "BetterAuth: Email/Password"],
          assumptions: [],
        })}`,
      }),
    );

    const reqPlan = createRequirementsAndPlanNodes({
      router: mockLlm,
      chat: mockLlm,
      verifier: mockLlm,
      planner: mockLlm,
      builder: mockLlm,
    });
    const res = await reqPlan.syncRequirements(
      makeTestState({
        messages: [new HumanMessage("use defaults")],
      }),
      {},
    );
    expect(res.requirements.status).toBe("confirmed");
    expect(res.requirements.functional).toEqual([
      "[Page / | Landing Page | public] Hero overview",
      "[Page /login | Sign In | public] Sign in form",
      "[Page /dashboard | Dashboard | private] Manage items",
    ]);
  });

  it("repairs unfilled <route>/<functionality> placeholders in requirementsAgent DISCOVERY_DRAFT", async () => {
    const mockLlm = createStubChatModel();
    let callIdx = 0;
    vi.spyOn(mockLlm, "invoke").mockImplementation(async () => {
      callIdx += 1;
      if (callIdx === 1) {
        return new AIMessageChunk({
          content: [
            "1. Which OAuth providers do you want?",
            "<!-- DISCOVERY_DRAFT -->",
            "Security: Protected / Hybrid (BetterAuth v1.6, middleware)",
            "Scale: <existing scale tier + traits>",
            "Pages:",
            "  private (logged in):",
            "    - /<route> (<Page Name>)",
            "      - <functionality1>",
            "<!-- /DISCOVERY_DRAFT -->",
          ].join("\n"),
        });
      }
      return new AIMessageChunk({
        content: JSON.stringify({
          functional: [
            "[ /chat | New Chat | private ] Start new AI conversations",
            "[ /chat/[id] | Chat Thread | private ] Stream replies and view history",
            "[ / | Landing | public ] Product overview",
            "[ /login | Sign In | public ] Sign-in form",
            "[ /register | Sign Up | public ] Account registration",
          ],
          nonFunctional: [
            "Protected / Hybrid",
            "~1k DAU (MVP)",
            "Realtime Updates (<1s)",
            "BetterAuth: Email/Password",
          ],
          assumptions: [],
        }),
      });
    });

    const reqPlan = createRequirementsAndPlanNodes({
      router: mockLlm,
      chat: mockLlm,
      verifier: mockLlm,
      planner: mockLlm,
      builder: mockLlm,
    });
    const res = await reqPlan.requirementsAgent(
      makeTestState({
        messages: [new HumanMessage("help me build a chat gpt like app")],
      }),
      {},
    );

    const text = String(res.messages[0]?.content ?? "");
    expect(text).toContain("<!-- DISCOVERY_CARD -->");
    expect(text).toContain("- /chat (New Chat)");
    expect(text).toContain("- /chat/[id] (Chat Thread)");
    expect(text).toContain("3. onSignIn = /chat");
    expect(text).not.toContain("/<route>");
    expect(text).not.toContain("<functionality1>");
    expect(text).not.toContain("<existing scale tier + traits>");
  });

  it("asks for AI Agent implementation details in Plan Mode on an empty canvas instead of LangGraph node distinct-name clarification", async () => {
    const capturedDiscoveryPrompts: string[] = [];
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      if (sys.includes("Analyze the user's latest message")) {
        // Even if the router guesses EDIT_SYSTEM/affectsRequirements:false, empty-canvas guards must keep it in Plan Mode
        return new AIMessageChunk({
          content: JSON.stringify({
            intent: "EDIT_SYSTEM",
            affectsRequirements: false,
            readyForRequirementsSync: false,
            planDecision: "not_applicable",
          }),
        });
      }
      capturedDiscoveryPrompts.push(sys);
      return new AIMessageChunk({
        content: [
          "1. What core tasks and LangGraph workflow steps should your AI agent run?",
          "2. Which LLM provider/model, tools, and checkpointer (`postgres`, `redis`, or `memory`) do you want?",
          "3. Do you want SSE/WebSocket streaming and a protected Web UI (`/chat`) or API-only?",
          "<!-- DISCOVERY_DRAFT -->",
          "Security: Protected / Hybrid (BetterAuth v1.6, middleware)",
          "Scale: ~1k DAU (MVP), Realtime Updates (<1s)",
          "AI Agent: LangGraph (postgres)",
          "Pages:",
          "  private (logged in):",
          "    - /chat (Agent Workspace)",
          "      - Stream AI agent responses",
          "  public:",
          "    - / (Landing)",
          "      - Agent overview",
          "    - /not-found (Not Found)",
          "      - 404 fallback",
          "    - /login (Sign In)",
          "      - Sign in",
          "    - /register (Sign Up)",
          "      - Sign up",
          "Auth Providers: Email/Password",
          "Auth Redirects:",
          "  1. signIn = /login",
          "  2. signUp = /register",
          "  3. onSignIn = /chat",
          "  4. onSignUp = /chat",
          "  5. onSignOut = /login",
          "Roles / Org: none",
          "<!-- /DISCOVERY_DRAFT -->",
        ].join("\n"),
      });
    });

    const nodes = createAgentNodes(mockLlm);
    const reqPlan = createRequirementsAndPlanNodes(mockLlm);

    // 1. Empty canvas + Plan Mode ON + pending requirements -> routes to requirementsAgent (never componentClarification)
    for (const phrase of [
      "help me build an AI Agent",
      "create an AI Agent",
      "add an AI Agent",
    ]) {
      expect(isDirectCanvasComponentEditRequest(phrase, false)).toBe(false);
      const pendingState = makeTestState({
        planMode: true,
        canvasStateContext: "The canvas is currently EMPTY (0 nodes, 0 edges).",
        messages: [new HumanMessage(phrase)],
        requirements: DEFAULT_REQUIREMENTS,
        implementationPlan: DEFAULT_PLAN,
      });
      const intentRes = await nodes.intentIdentifier(pendingState, {});
      expect(intentRes.directCanvasEdit).toBe(false);
      expect(routeAfterIntent({ ...pendingState, ...intentRes })).toBe("requirementsAgent");
    }

    // 2. requirementsAgent prompts specifically for AI Agent implementation plan details
    const emptyAgentState = makeTestState({
      planMode: true,
      canvasStateContext: "The canvas is currently EMPTY (0 nodes, 0 edges).",
      messages: [new HumanMessage("help me build an AI Agent")],
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: DEFAULT_PLAN,
    });
    const reqRes = await reqPlan.requirementsAgent(emptyAgentState, {});
    expect(String(reqRes.messages[0]?.content ?? "")).toContain("<!-- DISCOVERY_CARD -->");
    expect(capturedDiscoveryPrompts[0]).toContain("Agent Purpose & LangGraph Workflow Steps");
    expect(capturedDiscoveryPrompts[0]).toContain("LLM Provider, Tools & Data");
    expect(capturedDiscoveryPrompts[0]).toContain("Memory, Checkpointer & Streaming");
    expect(capturedDiscoveryPrompts[0]).toContain("AI Agent: LangGraph (postgres)");

    // 3. Empty canvas + Plan Mode ON + confirmed specs + plan.status="none" -> does NOT hijack into directCanvasEdit
    const confirmedEmptyState = makeTestState({
      planMode: true,
      canvasStateContext: "The canvas is currently EMPTY (0 nodes, 0 edges).",
      messages: [new HumanMessage("help me build an AI Agent")],
      requirements: {
        functional: ["[Page / | Home | public] Landing"],
        nonFunctional: ["Public / Unsecured"],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "", status: "none" },
    });
    const confirmedIntent = await nodes.intentIdentifier(confirmedEmptyState, {});
    expect(confirmedIntent.directCanvasEdit).toBe(false);
    expect(confirmedIntent.askBeforeSpecOrPlanEdit).toBe(true);
    expect(routeAfterIntent({ ...confirmedEmptyState, ...confirmedIntent })).toBe("chatAgent");

    // 4. Populated canvas + "help me build an AI Agent" -> STILL routes to canvasAgent for component clarification
    const populatedState = makeTestState({
      planMode: true,
      canvasStateContext: [
        "### EXISTING CANVAS NODES (2)",
        "- **Main API** [id: `svc_api`, type: `service`]",
        "- **Web App** [id: `webapp_1`, type: `webApp`]",
      ].join("\n"),
      messages: [new HumanMessage("help me build an AI Agent")],
      requirements: {
        functional: ["[Page / | Home | public] Landing"],
        nonFunctional: ["Public / Unsecured"],
        assumptions: [],
        status: "confirmed",
      },
      implementationPlan: { content: "", status: "none" },
    });
    const populatedIntent = await nodes.intentIdentifier(populatedState, {});
    expect(populatedIntent.directCanvasEdit).toBe(true);
    expect(routeAfterIntent({ ...populatedState, ...populatedIntent })).toBe("canvasAgent");
  });

  it("tags semanticNodeMatcher as internal_silent and prevents premature update_existing on Turn 1", async () => {
    const routerModel = createStubChatModel();
    const capturedConfigs: Array<Record<string, unknown> | undefined> = [];

    vi.spyOn(routerModel, "invoke").mockImplementation(async (_input, config) => {
      capturedConfigs.push(config as Record<string, unknown> | undefined);
      return new AIMessageChunk({
        content: JSON.stringify({
          intent: "update_existing",
          matchedCandidateId: "lg_chat",
          similarityPercent: 100,
          matchKind: "same",
          extractedNewName: null,
          extractedNewRoute: null,
          reason: "Matches chat agent",
        }),
      });
    });

    const canvasWithChatAgent = [
      "### EXISTING CANVAS NODES (1)",
      "- **chat agent** [id: `lg_chat`, type: `langgraph`]",
    ].join("\n");

    const analysis = await analyzeDirectComponentConflictWithAI(
      [new HumanMessage("help me build an AI Agent")],
      canvasWithChatAgent,
      routerModel,
    );

    expect(capturedConfigs[0]?.tags).toContain("internal_silent");
    expect((capturedConfigs[0]?.metadata as { internalSilent?: boolean } | undefined)?.internalSilent).toBe(
      true,
    );
    expect(analysis.status).toBe("existing_component_conflict");
    if (analysis.status === "existing_component_conflict") {
      expect(analysis.existingId).toBe("lg_chat");
    }
  });

  it("preserves initiating web page request across clarification turns in verification and extracts requested routes", () => {
    const messages = [
      new HumanMessage("add private web pages /new and /chat/:id"),
      new AIMessage(
        "1. Access control: Who should be able to access this private webpage?\n2. Page requirements & actions",
      ),
      new HumanMessage("any signedin users"),
    ];

    const effectiveRequest = getEffectiveUserRequestText(messages);
    expect(effectiveRequest).toContain("add private web pages /new and /chat/:id");
    expect(effectiveRequest).toContain("any signedin users");
    expect(extractRequestedPageRoutes(effectiveRequest)).toEqual(["/new", "/chat/id"]);
  });

  it("loops verification feedback back to canvasAgent on public page contradiction without triggering existing_page_conflict or false gaveUpWithoutTools after reflectAgent", async () => {
    const capturedBuilderInputs: BaseMessage[][] = [];
    const mockLlm = createStubChatModel();
    vi.spyOn(mockLlm, "bindTools").mockImplementation(() => mockLlm);
    vi.spyOn(mockLlm, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      const sys = String(msgs[0]?.content ?? "");
      if (sys.includes("Strict System Architecture Verification Agent") || sys.includes("System Architecture Verification Agent")) {
        return new AIMessageChunk({
          content: JSON.stringify({
            passed: false,
            missingItems: [],
            summary: "Page /pricing is configured as private, which contradicts the requirement that it is a public page.",
          }),
        });
      }
      capturedBuilderInputs.push(msgs);
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "tc_fix_public",
            name: "upsert_web_page",
            args: { nodeId: "page_pricing", route: "/pricing", accessType: "public", requireAuth: false, zoneId: "public" },
          },
        ],
      });
    });

    const nodes = createAgentNodes(mockLlm);
    const canvasWithWrongPrivatePage = [
      "### EXISTING CANVAS NODES (2)",
      "- **WebApp** [id: `webapp_1`, type: `webApp`]",
      "- **/pricing** [id: `page_pricing`, type: `webPage`]",
      "  route=/pricing, access=private, requireAuth=true",
    ].join("\n");
    const mockSnapshot = {
      rawNodes: [
        {
          nodeId: "auth_1",
          type: "auth",
          position: { x: -200, y: 0 },
          data: {
            label: "Auth",
            tableMappings: { userEntityId: "entity_user" },
          },
        },
        {
          nodeId: "webapp_1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WebApp",
            authNodeId: "auth_1",
            zones: [
              { id: "public", name: "Public", handleId: "public-in", accessType: "public" as const },
              { id: "private", name: "Private", handleId: "private-in", accessType: "protected" as const },
            ],
          },
        },
        {
          nodeId: "page_pricing",
          type: "webPage",
          position: { x: 200, y: 0 },
          data: {
            label: "/pricing",
            route: "/pricing",
            accessType: "private" as const,
            requireAuth: true,
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "e_auth",
          source: "auth_1",
          target: "webapp_1",
          type: "connection",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        },
        {
          edgeId: "e_bad",
          source: "webapp_1",
          target: "page_pricing",
          type: "connection",
          sourceHandle: "private-in",
          targetHandle: "page-in",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    vi.mocked(fetchCanvasElements)
      .mockResolvedValueOnce(mockSnapshot)
      .mockResolvedValueOnce(mockSnapshot)
      .mockResolvedValueOnce(mockSnapshot);

    // Pass 1 verifyAgent fails (missingItems empty -> falls back to summary, canRetry = true)
    const pass1State = makeTestState({
      messages: [
        new HumanMessage("add a public page /pricing"),
        new AIMessage({ content: "", tool_calls: [{ id: "tc_1", name: "upsert_web_page", args: {} }] }),
        new ToolMessage({ content: JSON.stringify({ ok: true }), tool_call_id: "tc_1", name: "upsert_web_page" }),
        new AIMessage("Created /pricing."),
      ],
      canvasStateContext: canvasWithWrongPrivatePage,
      directCanvasEdit: true,
      planMode: false,
      toolCallCount: 1,
      verifyRetries: 0,
      lastVerifyToolCallCount: 0,
    });

    const verify1 = await nodes.verifyAgent(pass1State, {});
    expect(verify1.verificationResult.passed).toBe(false);
    expect(verify1.verificationResult.canRetry).toBe(true);
    expect(verify1.verificationResult.missingItems).toEqual([
      "Page /pricing is configured as private, which contradicts the requirement that it is a public page.",
    ]);
    expect(verify1.lastVerifyToolCallCount).toBe(1);
    expect(routeAfterVerify(makeTestState({ ...pass1State, ...verify1 }))).toBe("canvasAgent");

    // Retry 1: canvasAgent must NOT stop at existing_page_conflict; it must call repair tools with feedback
    const retry1BuilderState = makeTestState({
      ...pass1State,
      ...verify1,
      verifyRetries: 1,
    });
    const repairRes = await nodes.canvasAgent(retry1BuilderState, {});
    expect((repairRes.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe("upsert_web_page");
    const lastBuilderCall = capturedBuilderInputs[capturedBuilderInputs.length - 1] ?? [];
    expect(String(lastBuilderCall[0]?.content ?? "")).toContain("VERIFICATION FEEDBACK");
    const trailingMsg = lastBuilderCall[lastBuilderCall.length - 1];
    expect(trailingMsg?.type).toBe("human");
    expect(String(trailingMsg?.content ?? "")).toContain("contradicts the requirement that it is a public page");

    // After tools increment toolCallCount and reflectAgent closes with plain AIMessage,
    // verifyAgent on Retry 1 must still allow Retry 2 (toolCallCount 2 > lastVerifyToolCallCount 1)
    const afterReflectState = makeTestState({
      ...retry1BuilderState,
      toolCallCount: 2,
      messages: [
        ...retry1BuilderState.messages,
        repairRes.messages[0]!,
        new ToolMessage({ content: JSON.stringify({ ok: true }), tool_call_id: "tc_fix_public", name: "upsert_web_page" }),
        new AIMessage("Updated /pricing to public."),
      ],
    });
    const verify2 = await nodes.verifyAgent(afterReflectState, {});
    expect(verify2.verificationResult.passed).toBe(false);
    expect(verify2.verificationResult.canRetry).toBe(true);
    expect(routeAfterVerify(makeTestState({ ...afterReflectState, ...verify2, verifyRetries: 2 }))).toBe("canvasAgent");

    // Also verify shouldContinue routes non-directCanvasEdit retries without tool calls to verifyAgent
    expect(
      shouldContinue(
        makeTestState({
          planMode: true,
          directCanvasEdit: false,
          implementationPlan: { content: "## Plan", status: "nodes_built" },
          verifyRetries: 1,
          verificationResult: verify1.verificationResult,
          messages: [new HumanMessage("fix"), new AIMessage("Could not update")],
        }),
      ),
    ).toBe("verifyAgent");
  });

  it("audits public WebPages wired to protected zones or with requireAuth=true", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "app_1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WebApp",
            zones: [
              { id: "public", name: "Public", handleId: "public-in", accessType: "public" as const },
              { id: "private", name: "Private", handleId: "private-in", accessType: "protected" as const },
            ],
          },
        },
        {
          nodeId: "page_pub_bad_zone",
          type: "webPage",
          position: { x: 200, y: 0 },
          data: {
            label: "/pricing",
            route: "/pricing",
            accessType: "public",
            requireAuth: false,
          },
        },
        {
          nodeId: "page_pub_bad_auth",
          type: "webPage",
          position: { x: 200, y: 120 },
          data: {
            label: "/about",
            route: "/about",
            accessType: "public",
            requireAuth: true,
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "e_pub_to_priv",
          source: "app_1",
          target: "page_pub_bad_zone",
          type: "connection",
          sourceHandle: "private-in",
          targetHandle: "page-in",
        },
        {
          edgeId: "e_pub_bad_auth",
          source: "app_1",
          target: "page_pub_bad_auth",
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

    expect(warnings.some((w) => w.includes('Public WebPage "page_pub_bad_zone"') && w.includes('protected zone "private"'))).toBe(true);
    expect(warnings.some((w) => w.includes('WebPage "page_pub_bad_auth"') && w.includes("requireAuth is true"))).toBe(true);
  });

  it("asks for clarity on external packages/imports or reusing transformers, inputs, logic, and outputs when adding a transformer", async () => {
    // 1. Underspecified request -> needs_transformer_details
    const initial = analyzeDirectComponentConflict([
      new HumanMessage("add a transformer to generate a uuid"),
    ]);
    expect(initial.status).toBe("needs_transformer_details");
    if (initial.status !== "needs_transformer_details") return;

    const prompt = buildComponentConflictClarificationPrompt(initial);
    expect(prompt).toMatch(/external npm package/i);
    expect(prompt).toMatch(/import a function/i);
    expect(prompt).toMatch(/reuse\/import another transformer/i);
    expect(prompt).toMatch(/input variables/i);
    expect(prompt).toMatch(/logic/i);
    expect(prompt).toMatch(/output variables/i);

    // 2. Existing unrelated transformer on canvas -> no false conflict, lists reusable transformer
    const canvasWithFormatDate = `### Live Canvas State
- **formatDate** [id: \`tr_fmt\`, type: \`transformer\`]
  fn=formatDate, scope=global, ref=; handles=\`transformer-in\`, \`transformer-out\``;

    const withUnrelated = analyzeDirectComponentConflict(
      [new HumanMessage("add a transformer to generate a uuid")],
      canvasWithFormatDate,
    );
    expect(withUnrelated.status).toBe("needs_transformer_details");
    if (withUnrelated.status === "needs_transformer_details") {
      const promptWithExisting = buildComponentConflictClarificationPrompt(
        withUnrelated,
        canvasWithFormatDate,
      );
      expect(promptWithExisting).toContain("`formatDate` (`tr_fmt`)");
    }

    // 3. Follow-up answer after clarification question -> ready
    const aiClarification =
      "Before creating this transformer, could you clarify:\n1. External packages to install & function to import, or reuse another transformer?\n2. Input variables?\n3. Logic?\n4. Output variables?";
    expect(isTransformerDetailsQuestion(aiClarification)).toBe(true);
    const followUpReply =
      "Install uuid and import v4, no input variables, logic: return { id: v4() }, output variable id: string";
    expect(isComponentClarificationFollowUp(followUpReply, aiClarification)).toBe(true);

    const resolved = analyzeDirectComponentConflict([
      new HumanMessage("add a transformer to generate a uuid"),
      new AIMessage(aiClarification),
      new HumanMessage(followUpReply),
    ]);
    expect(resolved.status).toBe("ready");
    if (resolved.status === "ready") {
      expect(resolved.kind).toBe("transformer");
      expect(resolved.combinedDetails).toContain("Install uuid");
    }

    // 4. Matching existing transformer on canvas -> existing_component_conflict
    const canvasWithUuid = `### Live Canvas State
- **generateUuid** [id: \`tr_uuid\`, type: \`transformer\`]
  fn=generateUuid, scope=global, ref=; handles=\`transformer-in\`, \`transformer-out\``;
    const conflict = analyzeDirectComponentConflict(
      [new HumanMessage("add a transformer to generate a uuid")],
      canvasWithUuid,
    );
    expect(conflict.status).toBe("existing_component_conflict");
    if (conflict.status === "existing_component_conflict") {
      expect(conflict.kind).toBe("transformer");
      expect(conflict.existingId).toBe("tr_uuid");
    }

    // 5. Initial request with all details specified -> ready immediately
    const fullySpecified = analyzeDirectComponentConflict([
      new HumanMessage(
        "add a transformer to generate a uuid using npm package uuid (import v4), no input variables, logic: call v4(), output variable uuid: string",
      ),
    ]);
    expect(fullySpecified.status).toBe("ready");
    if (fullySpecified.status === "ready") {
      expect(fullySpecified.kind).toBe("transformer");
    }
  });

  it("routes directCanvasEdit transformer turns to verifyAgent on first completion", () => {
    expect(
      shouldContinue(
        makeTestState({
          planMode: false,
          directCanvasEdit: true,
          messages: [
            new HumanMessage("add a transformer to generate a uuid"),
            new ToolMessage({
              content: JSON.stringify({ ok: true, nodeId: "tr_1" }),
              tool_call_id: "tc_tr_1",
              name: "upsert_transformer",
            }),
            new AIMessage("Created transformer."),
          ],
        }),
      ),
    ).toBe("verifyAgent");

    expect(
      shouldContinue(
        makeTestState({
          planMode: false,
          directCanvasEdit: true,
          messages: [
            new HumanMessage("add a service"),
            new ToolMessage({
              content: JSON.stringify({ ok: true, nodeId: "svc_1" }),
              tool_call_id: "tc_svc_1",
              name: "upsert_service",
            }),
            new AIMessage("Created service."),
          ],
        }),
      ),
    ).toBe("__end__");
  });
});
