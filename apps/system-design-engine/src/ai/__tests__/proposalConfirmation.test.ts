import { describe, expect, it, vi } from "vitest";
import { AIMessage, AIMessageChunk, BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { ChatOpenAICompletions } from "@langchain/openai";
import { createAgentNodes } from "../agent/nodes";
import {
  buildConfirmedProposalInstruction,
  extractInterruptedEditContext,
  extractPrecedingAssistantContext,
} from "../agent/proposalConfirmation";
import { routeAfterIntent, shouldContinue } from "../agent/router";
import { buildChatAssistantPrompt } from "../prompts";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../state";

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

function createStubChatModel(): ChatOpenAICompletions {
  return new ChatOpenAICompletions({
    apiKey: "test-api-key",
    model: "test-model",
    configuration: { baseURL: "https://example.invalid/v1" },
  });
}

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
    canvasSnapshot: null,
    canvasRevision: undefined,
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

function extractMessagesArray(input: unknown): BaseMessage[] {
  if (Array.isArray(input)) {
    return input.filter((item): item is BaseMessage => item instanceof BaseMessage);
  }
  return [];
}

describe("assistant proposal confirmation via LLM intent matching", () => {
  const loginProposalText = [
    "Current state of `/login`: wired to public zone, but missing sign-in form and `signInEmail` action.",
    "",
    "### Proposed Design & Flow",
    "- Add `email` and `password` inputs plus `isSubmitting` / `error` state on `/login`.",
    "- Add a Sign In button calling Better Auth `signInEmail` (`type: \"auth\"`) and redirect to `/chat`.",
    "",
    "Would you like me to proceed with adding the sign-in form and Better-Auth action to the /login page? (yes / no)",
  ].join("\n");

  it("instructs chatAgent to propose a concrete design/flow and ask 'Would you like me to proceed this way?'", () => {
    const prompt = buildChatAssistantPrompt("Canvas has /login");
    expect(prompt).toContain("Would you like me to proceed this way?");
    expect(prompt).toContain("NEVER end with open-ended prompts");
    expect(prompt).toContain("delegate_to_canvas_subagents");
  });

  it("extracts preceding assistant proposal structurally without word-list matching and excludes cards", () => {
    const ctx = extractPrecedingAssistantContext([
      new HumanMessage("is login good?"),
      new AIMessage(`<!-- AGENT_TRACE:{"steps":[]} -->\n${loginProposalText}`),
      new HumanMessage("yes please"),
    ]);

    expect(ctx).not.toBeNull();
    expect(ctx?.latestUserText).toBe("yes please");
    expect(ctx?.initiatingUserText).toBe("is login good?");
    expect(ctx?.assistantMessageText).toContain("signInEmail");
    expect(ctx?.assistantMessageText).not.toContain("AGENT_TRACE");

    const built = buildConfirmedProposalInstruction({
      ctx,
      resolvedInstruction: "Add email/password form and signInEmail action on /login",
    });
    expect(built).toContain("yes please");
    expect(built).toContain("is login good?");
    expect(built).toContain("Add email/password form and signInEmail action on /login");
    expect(built).toContain("Confirmed Assistant Proposal:");

    expect(
      extractPrecedingAssistantContext([
        new HumanMessage("build slack"),
        new AIMessage("<!-- MINI_DESIGN_CARD -->\n### Design: Slack"),
        new HumanMessage("yes please"),
      ]),
    ).toBeNull();
  });

  it("routes CONFIRM_ASSISTANT_PROPOSAL from intentIdentifier to canvasAgent and verifyAgent without clarification loops", async () => {
    const routerModel = createStubChatModel();
    let capturedIntentPrompt = "";
    vi.spyOn(routerModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedIntentPrompt = String(msgs[0]?.content ?? "");
      return new AIMessageChunk({
        content: JSON.stringify({
          route: "CONFIRM_ASSISTANT_PROPOSAL",
          targetDomains: ["webPage", "auth", "stateStore"],
          resolvedInstruction:
            "Update /login with email/password inputs, Sign In button bound to Better Auth signInEmail, and post-login redirect to /chat.",
        }),
      });
    });

    const builderModel = createStubChatModel();
    let plannerUserPrompt = "";
    let builderInvokedWithTools = false;
    vi.spyOn(builderModel, "withStructuredOutput").mockImplementation(() => ({
      invoke: async (input: unknown) => {
        const msgs = extractMessagesArray(input);
        plannerUserPrompt = String(msgs[1]?.content ?? "");
        const parsed = {
          isValid: true,
          steps: [
            {
              title: "Update /login section with email/password form and signInEmail",
              operation: "update" as const,
              target: "/login",
            },
          ],
        };
        return {
          raw: new AIMessage(JSON.stringify(parsed)),
          parsed,
        };
      },
    }) as unknown as ReturnType<ChatOpenAICompletions["withStructuredOutput"]>);

    vi.spyOn(builderModel, "bindTools").mockImplementation(() => builderModel);
    vi.spyOn(builderModel, "invoke").mockImplementation(async () => {
      builderInvokedWithTools = true;
      return new AIMessageChunk({
        content: "",
        tool_calls: [
          {
            id: "tc_login_1",
            name: "upsert_web_page_section",
            args: { webPageNodeId: "page_login", name: "Main Content" },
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
          summary: "Updated /login with email/password inputs and signInEmail action.",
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

    const messages = [
      new HumanMessage("is login good?"),
      new AIMessage(loginProposalText),
      new HumanMessage("yes please"),
    ];

    const state = makeTestState({
      messages,
      canvasStateContext:
        "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page_login`, type: `webPage`] route=/login",
      implementationPlan: { content: "Old plan", status: "approved" },
    });

    const intentRes = await nodes.intentIdentifier(state, {});
    expect(capturedIntentPrompt).toContain("CONFIRM_ASSISTANT_PROPOSAL");
    expect(intentRes.directCanvasEdit).toBe(true);
    expect(intentRes.intent).toBe("EDIT_SYSTEM");
    expect(intentRes.activeSpecialistTask?.instruction).toContain("signInEmail");
    expect(routeAfterIntent({ ...state, ...intentRes })).toBe("canvasAgent");

    const canvasRes = await nodes.canvasAgent({ ...state, ...intentRes }, {});
    expect(plannerUserPrompt).toContain("Confirmed Assistant Proposal:");
    expect(plannerUserPrompt).toContain("Recent Conversation History:");
    expect(plannerUserPrompt).toContain("signInEmail");
    expect(builderInvokedWithTools).toBe(true);
    expect((canvasRes.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_web_page_section",
    );

    await nodes.verifyAgent({ ...state, ...intentRes }, {});
    expect(capturedVerifyPrompt).toContain("Confirmed Assistant Proposal:");
    expect(capturedVerifyPrompt).toContain("signInEmail");

    expect(
      shouldContinue(
        makeTestState({
          directCanvasEdit: true,
          implementationPlan: { content: "Old plan", status: "approved" },
          messages: [new HumanMessage("add /foo"), new AIMessage("Is it public or private?")],
        }),
      ),
    ).toBe("__end__");
  });

  it("closes chatAgent cleanly after MAX_CHAT_TOOL_TURNS while preserving gathered tool outputs and omitting tool directives", async () => {
    const chatModel = createStubChatModel();
    let capturedSystem = "";
    let capturedUserBlock = "";
    vi.spyOn(chatModel, "bindTools").mockImplementation(() => {
      throw new Error("bindTools must not be called when tool limit is reached");
    });
    vi.spyOn(chatModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedSystem = String(msgs[0]?.content ?? "");
      capturedUserBlock = String(msgs[msgs.length - 1]?.content ?? "");
      return new AIMessageChunk({
        content: "Here is the current `/login` state and proposed design. Would you like me to proceed this way?",
      });
    });

    const nodes = createAgentNodes(chatModel);
    const res = await nodes.chatAgent(
      makeTestState({
        messages: [
          new HumanMessage("is login good?"),
          new AIMessage({ content: "", tool_calls: [{ id: "t1", name: "query_canvas_nodes", args: {} }] }),
          new ToolMessage({ content: "Found /login page", tool_call_id: "t1", name: "query_canvas_nodes" }),
          new AIMessage({ content: "", tool_calls: [{ id: "t2", name: "get_node_details", args: {} }] }),
          new ToolMessage({ content: "Main Content has only inputText hook", tool_call_id: "t2", name: "get_node_details" }),
          new AIMessage({ content: "", tool_calls: [{ id: "t3", name: "traverse_canvas_graph", args: {} }] }),
          new ToolMessage({ content: "AuthNode wired to WebApp", tool_call_id: "t3", name: "traverse_canvas_graph" }),
        ],
      }),
      {},
    );

    expect(capturedSystem).toContain("Tools are NOT available in this step");
    expect(capturedSystem).not.toContain("delegate_to_canvas_subagents");
    expect(capturedUserBlock).toContain("Main Content has only inputText hook");
    expect(capturedUserBlock).toContain("AuthNode wired to WebApp");
    expect(String(res.messages[0]?.content)).toContain("Would you like me to proceed this way?");
  });

  it("resumes interrupted proposal or direct-edit verification failures on 'continue' instead of jumping to an old approved roadmap", async () => {
    const signupProposal = [
      "Current state of `/signup`: `signUpSubmit` has a stray `post(\"/api\")` step, duplicate `signUpEmail` action, and generic `card` bindings.",
      "",
      "Would you like me to proceed this way?",
    ].join("\n");

    // 1. Interrupted turn: "is signup good?" -> AI proposal -> "yes proceed" -> (stream crashed, no AI reply) -> "continue"
    const interruptedMsgs = [
      new HumanMessage("is signup good?"),
      new AIMessage(signupProposal),
      new HumanMessage("yes proceed"),
      new HumanMessage("continue"),
    ];

    const interrupted = extractInterruptedEditContext(interruptedMsgs);
    expect(interrupted?.kind).toBe("interrupted_turn");
    expect(interrupted?.unresolvedUserText).toBe("yes proceed");
    expect(interrupted?.precedingProposal?.initiatingUserText).toBe("is signup good?");

    const routerModel = createStubChatModel();
    vi.spyOn(routerModel, "invoke").mockResolvedValueOnce(
      new AIMessageChunk({
        // Even if the classifier tries to route "continue" to MINI_DESIGN because of old approved plan
        content: JSON.stringify({ route: "MINI_DESIGN", targetDomains: [] }),
      }),
    );

    const nodes = createAgentNodes(routerModel);
    const oldApprovedState = makeTestState({
      messages: interruptedMsgs,
      implementationPlan: {
        content: "### Design: Chat App\n#### 4. Feature Implementation Roadmap\n- [ ] **Feature 1: Onboarding & WebSocket** — Auth + WebSocket",
        status: "approved",
      },
    });

    const intentAfterCrash = await nodes.intentIdentifier(oldApprovedState, {});
    expect(intentAfterCrash.directCanvasEdit).toBe(true);
    expect(intentAfterCrash.directEditDomains).toContain("webPage");
    expect(intentAfterCrash.directEditDomains).toContain("auth");
    expect(intentAfterCrash.directEditDomains).not.toContain("websocket");
    expect(intentAfterCrash.activeSpecialistTask?.instruction).toContain("is signup good?");
    expect(routeAfterIntent({ ...oldApprovedState, ...intentAfterCrash })).toBe("canvasAgent");

    // 2. Direct-edit verification failure followed by "continue"
    const failedVerifyMsgs = [
      new HumanMessage("fix /signup form inputs and remove post('/api')"),
      new AIMessage("Verification found unresolved gaps:\n\nMissing email input binding on /signup."),
      new HumanMessage("continue"),
    ];
    const failedCtx = extractInterruptedEditContext(failedVerifyMsgs);
    expect(failedCtx?.kind).toBe("direct_edit_failure");
    expect(failedCtx?.unresolvedUserText).toContain("fix /signup");

    vi.spyOn(routerModel, "invoke").mockResolvedValueOnce(
      new AIMessageChunk({
        content: JSON.stringify({ route: "MINI_DESIGN", targetDomains: [] }),
      }),
    );
    const intentAfterVerifyFail = await nodes.intentIdentifier(
      makeTestState({
        messages: failedVerifyMsgs,
        implementationPlan: {
          content: "### Design: Old Plan\n#### 4. Feature Implementation Roadmap\n- [ ] **Feature 1: WebSocket**",
          status: "approved",
        },
      }),
      {},
    );
    expect(intentAfterVerifyFail.directCanvasEdit).toBe(true);
    expect(intentAfterVerifyFail.activeSpecialistTask?.instruction).toContain("fix /signup");
    expect(intentAfterVerifyFail.activeSpecialistTask?.instruction).toContain("Missing email input binding");
  });
});
