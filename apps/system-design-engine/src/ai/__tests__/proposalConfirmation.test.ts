import { describe, expect, it, vi } from "vitest";
import { AIMessage, AIMessageChunk, BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda, type Runnable } from "@langchain/core/runnables";
import { ChatOpenAICompletions } from "@langchain/openai";
import type { FetchedCanvasElements } from "../utils";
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

function createMockBuilderChatModel(opts: {
  onStructured: (input: BaseLanguageModelInput) => Record<string, unknown> | Promise<Record<string, unknown>>;
  onToolsInvoke: () => AIMessageChunk | Promise<AIMessageChunk>;
}): BaseChatModel {
  class MockBuilderChatModel extends BaseChatModel {
    constructor() {
      super({});
    }
    _llmType(): string {
      return "mock-builder";
    }
    async _generate(): Promise<ChatResult> {
      return { generations: [{ text: "", message: await opts.onToolsInvoke() }] };
    }
    bindTools(
      tools: BindToolsInput[],
    ): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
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
          const parsed = await opts.onStructured(input);
          return new AIMessageChunk({
            content: JSON.stringify(parsed),
            tool_calls: [{ id: "tc_struct", name: fnName, args: parsed }],
          });
        });
      }
      return RunnableLambda.from(async () => opts.onToolsInvoke());
    }
  }
  return new MockBuilderChatModel();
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

function extractMessagesArray(input: unknown): BaseMessage[] {
  if (Array.isArray(input)) {
    return input.filter((item): item is BaseMessage => item instanceof BaseMessage);
  }
  return [];
}

describe("assistant proposal confirmation via LLM intent matching", () => {
  const loginProposalText = [
    "Current state of `/login`: wired to public zone, but missing sign-in form and `signInWithEmail` action.",
    "",
    "### Proposed Design & Flow",
    "- Add `email` and `password` inputs plus `isSubmitting` / `error` state on `/login`.",
    "- Add a Sign In button calling Better Auth `signInWithEmail` (`type: \"auth\"`) and redirect to `/chat`.",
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
    expect(ctx?.assistantMessageText).toContain("signInWithEmail");
    expect(ctx?.assistantMessageText).not.toContain("AGENT_TRACE");

    const built = buildConfirmedProposalInstruction({
      ctx,
      resolvedInstruction: "Add email/password form and signInWithEmail action on /login",
    });
    expect(built).toContain("yes please");
    expect(built).toContain("is login good?");
    expect(built).toContain("Add email/password form and signInWithEmail action on /login");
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
            "Update /login with email/password inputs, Sign In button bound to Better Auth signInWithEmail, and post-login redirect to /chat.",
        }),
      });
    });

    let plannerUserPrompt = "";
    let builderInvokedWithTools = false;
    const builderModel = createMockBuilderChatModel({
      onStructured: (input) => {
        const msgs = extractMessagesArray(input);
        plannerUserPrompt = String(msgs[1]?.content ?? "");
        return {
          isValid: true,
          steps: [
            {
              title: "Update /login section with email/password form and signInWithEmail",
              operation: "update",
              target: "/login",
            },
          ],
        };
      },
      onToolsInvoke: () => {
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
      },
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
          summary: "Updated /login with email/password inputs and signInWithEmail action.",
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
    expect(intentRes.activeSpecialistTask?.instruction).toContain("signInWithEmail");
    expect(routeAfterIntent({ ...state, ...intentRes })).toBe("canvasAgent");

    const canvasRes = await nodes.canvasAgent({ ...state, ...intentRes }, {});
    expect(plannerUserPrompt).toContain("Confirmed Assistant Proposal:");
    expect(plannerUserPrompt).toContain("Recent Conversation History:");
    expect(plannerUserPrompt).toContain("signInWithEmail");
    expect(builderInvokedWithTools).toBe(true);
    expect((canvasRes.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_web_page_section",
    );

    await nodes.verifyAgent({ ...state, ...intentRes }, {});
    expect(capturedVerifyPrompt).toContain("Confirmed Assistant Proposal:");
    expect(capturedVerifyPrompt).toContain("signInWithEmail");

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
      "Current state of `/signup`: `signUpSubmit` has a stray `post(\"/api\")` step, duplicate `signUpWithEmail` action, and generic `card` bindings.",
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

  it("pauses ambiguous direct edits in canvasAgent with a proposed plan and executes when user replies 'proceed'", async () => {
    const signupCanvas =
      "### EXISTING CANVAS NODES (1)\n- **/signup** [id: `page_signup`, type: `webPage`] route=/signup";
    const proposedClarification = [
      "`/signup` currently has no state-update handlers configured.",
      "",
      "### Proposed Plan",
      "1. Bind `email` and `password` local state hooks to input `onChange` `hook_call` actions.",
      "2. Add a `clearForm` reset action on `/signup`.",
      "",
      "Would you like me to proceed this way?",
    ].join("\n");

    const routerModel = createStubChatModel();
    vi.spyOn(routerModel, "invoke")
      // Turn 1: ambiguous request -> DIRECT_CANVAS_EDIT with resolvedInstruction
      .mockResolvedValueOnce(
        new AIMessageChunk({
          content: JSON.stringify({
            route: "DIRECT_CANVAS_EDIT",
            targetDomains: ["webPage", "stateStore"],
            resolvedInstruction:
              "On the /signup page, add actions (handlers/buttons) to handle state variable updates.",
          }),
        }),
      )
      // Turn 2: user says "proceed" -> even if classifier leans MINI_DESIGN because of old approved plan, rescued to CONFIRM_ASSISTANT_PROPOSAL
      .mockResolvedValueOnce(
        new AIMessageChunk({
          content: JSON.stringify({
            route: "MINI_DESIGN",
            targetDomains: [],
          }),
        }),
      );

    let allowClarificationPlannerCalls = 0;
    let builderToolsCalled = false;
    const builderModel = createMockBuilderChatModel({
      onStructured: (input) => {
        allowClarificationPlannerCalls += 1;
        const msgs = extractMessagesArray(input);
        const sys = String(msgs[0]?.content ?? "");
        return sys.includes("AMBIGUITY & PLAN PROPOSAL")
          ? {
              isValid: true,
              needsClarification: true,
              clarificationMessage: proposedClarification,
              steps: [],
            }
          : {
              isValid: true,
              needsClarification: false,
              steps: [
                {
                  title: "Add email/password hook_call actions and clearForm on /signup",
                  operation: "update",
                  target: "/signup",
                },
              ],
            };
      },
      onToolsInvoke: () => {
        builderToolsCalled = true;
        return new AIMessageChunk({
          content: "",
          tool_calls: [
            {
              id: "tc_signup_1",
              name: "upsert_web_page_section",
              args: { webPageNodeId: "page_signup", name: "Main Content" },
            },
          ],
        });
      },
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    // Turn 1: Ambiguous request should NOT run WebPage Architect / tools — it should propose the plan and stop
    const turn1State = makeTestState({
      messages: [
        new HumanMessage("in @/signup\n add actions to handle the state variable updates"),
      ],
      canvasStateContext: signupCanvas,
      implementationPlan: { content: "Old approved roadmap", status: "approved" },
    });
    const turn1Intent = await nodes.intentIdentifier(turn1State, {});
    expect(routeAfterIntent({ ...turn1State, ...turn1Intent })).toBe("canvasAgent");

    const turn1Canvas = await nodes.canvasAgent({ ...turn1State, ...turn1Intent }, {});
    expect(allowClarificationPlannerCalls).toBe(1);
    expect(builderToolsCalled).toBe(false);
    expect(String(turn1Canvas.messages[0]?.content)).toContain(
      "Would you like me to proceed this way?",
    );
    expect(
      shouldContinue({
        ...turn1State,
        ...turn1Intent,
        ...turn1Canvas,
      }),
    ).toBe("__end__");

    // Turn 2: User replies "proceed" -> executes the confirmed plan via CONFIRM_ASSISTANT_PROPOSAL
    const turn2State = makeTestState({
      messages: [
        ...turn1State.messages,
        ...turn1Canvas.messages,
        new HumanMessage("proceed"),
      ],
      canvasStateContext: signupCanvas,
      implementationPlan: { content: "Old approved roadmap", status: "approved" },
      activeBuilder: turn1Canvas.activeBuilder ?? "",
    });
    const turn2Intent = await nodes.intentIdentifier(turn2State, {});
    expect(turn2Intent.directCanvasEdit).toBe(true);
    expect(turn2Intent.activeBuilder).toBe("");
    expect(turn2Intent.activeSpecialistTask?.instruction).toContain(
      "Confirmed Assistant Proposal:",
    );
    expect(turn2Intent.activeSpecialistTask?.instruction).toContain("clearForm");
    expect(routeAfterIntent({ ...turn2State, ...turn2Intent })).toBe("canvasAgent");

    const turn2Canvas = await nodes.canvasAgent({ ...turn2State, ...turn2Intent }, {});
    expect(allowClarificationPlannerCalls).toBe(2);
    expect(builderToolsCalled).toBe(true);
    expect((turn2Canvas.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_web_page_section",
    );
  });

  it("resumes an errored CHAT question on 'Continue' without executing an earlier unconfirmed proposal", async () => {
    const signupProposal = [
      "What currently exists: `/signup` page exists in the Public zone.",
      "",
      "### Proposed Plan",
      "1. Create form section and bind `submitSignup` to Better Auth `signUpWithEmail`.",
      "",
      "Would you like me to proceed this way?",
    ].join("\n");
    const networkErrorMsg =
      "<!-- AGENT_TRACE:{\"steps\":[{\"id\":\"s1\",\"agent\":\"chatAgent\",\"label\":\"Architecture Assistant\",\"status\":\"error\"}]} -->\n\nSorry, I encountered an error while designing the architecture: network error";

    const erroredQuestionMsgs = [
      new HumanMessage("the @/signup is missing the submit action"),
      new AIMessage(signupProposal),
      new HumanMessage("what fields are expected from the db?"),
      new AIMessage(networkErrorMsg),
      new HumanMessage("Continue"),
    ];

    // Error message must never be treated as a preceding assistant proposal
    expect(extractPrecedingAssistantContext(erroredQuestionMsgs)).toBeNull();

    // Error turn detector recovers the interrupted user question (even across multiple Continue retries)
    const errCtx = extractInterruptedEditContext(erroredQuestionMsgs);
    expect(errCtx?.kind).toBe("error_turn");
    expect(errCtx?.unresolvedUserText).toBe("what fields are expected from the db?");
    expect(errCtx?.unresolvedHumanIndex).toBe(2);

    const chainedErrCtx = extractInterruptedEditContext([
      ...erroredQuestionMsgs,
      new AIMessage(networkErrorMsg),
      new HumanMessage("Continue"),
    ]);
    expect(chainedErrCtx?.kind).toBe("error_turn");
    expect(chainedErrCtx?.unresolvedUserText).toBe(
      "what fields are expected from the db?",
    );
    expect(chainedErrCtx?.unresolvedHumanIndex).toBe(2);

    // 1. intentIdentifier evaluates the interrupted question directly (without "Continue") -> CHAT
    const routerModel = createStubChatModel();
    let capturedClassifierPrompt = "";
    vi.spyOn(routerModel, "invoke").mockImplementation(async (input) => {
      const msgs = extractMessagesArray(input);
      capturedClassifierPrompt = String(msgs[0]?.content ?? "");
      return new AIMessageChunk({
        content: JSON.stringify({ route: "CHAT", targetDomains: [] }),
      });
    });

    const chatModel = createStubChatModel();
    let boundToolNames: string[] = [];
    let capturedChatMsgs: BaseMessage[] = [];
    vi.spyOn(chatModel, "bindTools").mockImplementation((tools) => {
      boundToolNames = (tools as Array<{ name?: string }>)
        .map((t) => String(t.name ?? ""))
        .filter(Boolean);
      return chatModel;
    });
    vi.spyOn(chatModel, "invoke").mockImplementation(async (input) => {
      capturedChatMsgs = extractMessagesArray(input);
      return new AIMessageChunk({
        content: "The `user` table expects `name`, `email`, and `password`.",
      });
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: chatModel,
      verifier: routerModel,
      planner: routerModel,
      builder: routerModel,
    });

    const state = makeTestState({
      messages: erroredQuestionMsgs,
      implementationPlan: { content: "Old approved roadmap", status: "approved" },
    });

    const intentRes = await nodes.intentIdentifier(state, {});
    expect(capturedClassifierPrompt).toContain(
      "HUMAN: what fields are expected from the db?",
    );
    expect(capturedClassifierPrompt).not.toContain("HUMAN: Continue");
    expect(intentRes.intent).toBe("CHAT");
    expect(intentRes.directCanvasEdit).toBe(false);
    expect(routeAfterIntent({ ...state, ...intentRes })).toBe("chatAgent");

    // Even if classifier falls back to MINI_DESIGN on approved roadmap, pure question still rescues to CHAT
    vi.spyOn(routerModel, "invoke").mockResolvedValueOnce(
      new AIMessageChunk({
        content: JSON.stringify({ route: "MINI_DESIGN", targetDomains: [] }),
      }),
    );
    const rescuedIntent = await nodes.intentIdentifier(state, {});
    expect(rescuedIntent.intent).toBe("CHAT");
    expect(rescuedIntent.directCanvasEdit).toBe(false);

    // 2. chatAgent suppresses delegate_to_canvas_subagents and answers only the DB fields question
    const chatRes = await nodes.chatAgent({ ...state, ...intentRes }, {});
    expect(boundToolNames).not.toContain("delegate_to_canvas_subagents");
    expect(boundToolNames).toContain("query_canvas_nodes");
    expect(String(capturedChatMsgs[0]?.content ?? "")).toContain(
      "RESUMED QUESTION SCOPE",
    );
    const lastChatHuman = [...capturedChatMsgs]
      .reverse()
      .find((m) => m.type === "human");
    expect(String(lastChatHuman?.content ?? "")).toBe(
      "what fields are expected from the db?",
    );
    expect(String(chatRes.messages[0]?.content ?? "")).toContain(
      "The `user` table expects",
    );
  });

  it("resumes an errored proposal confirmation on 'Continue' via CONFIRM_ASSISTANT_PROPOSAL", async () => {
    const signupProposal = [
      "Current state of `/signup`: missing `signUpWithEmail` action.",
      "",
      "Would you like me to proceed this way?",
    ].join("\n");
    const erroredConfirmationMsgs = [
      new HumanMessage("the @/signup is missing the submit action"),
      new AIMessage(signupProposal),
      new HumanMessage("yes proceed"),
      new AIMessage(
        "Sorry, I encountered an error while designing the architecture: network error",
      ),
      new HumanMessage("Continue"),
    ];

    const routerModel = createStubChatModel();
    vi.spyOn(routerModel, "invoke").mockResolvedValueOnce(
      new AIMessageChunk({
        content: JSON.stringify({ route: "MINI_DESIGN", targetDomains: [] }),
      }),
    );

    const nodes = createAgentNodes(routerModel);
    const state = makeTestState({
      messages: erroredConfirmationMsgs,
      implementationPlan: { content: "Old approved roadmap", status: "approved" },
    });

    const intentRes = await nodes.intentIdentifier(state, {});
    expect(intentRes.directCanvasEdit).toBe(true);
    expect(intentRes.activeSpecialistTask?.instruction).toContain(
      "Confirmed Assistant Proposal:",
    );
    expect(routeAfterIntent({ ...state, ...intentRes })).toBe("canvasAgent");
  });

  it("passes hydrated WebPage traversal and audit findings into planDirectCanvasEdit for targeted 'fix @/login actions' requests", async () => {
    const loginCanvas = [
      "### EXISTING CANVAS NODES (2)",
      "- **My Web App** [id: `webapp-1`, type: `webApp`] port=3000",
      "- **/login** [id: `page-login`, type: `webPage`] route=/login, zoneId=public, access=public, connectedWebAppId=webapp-1",
      "### EXISTING CONNECTIONS (1)",
      "- [edge-1] `webapp-1` (public-in) --> `page-login` (page-in)",
    ].join("\n");

    const loginSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "webapp-1",
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "My Web App",
            zones: [{ id: "public", name: "Public", handleId: "public-in", accessType: "public" }],
          },
        },
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 300, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            zoneId: "public",
            accessType: "public",
            sections: [
              {
                id: "sec-main",
                name: "Main Content",
                actions: [
                  {
                    id: "act-submit",
                    name: "submitLogin",
                    event: "submit",
                    actionSteps: [{ id: "s1", order: 1, type: "auth", authOperation: "signInWithEmail" }],
                  },
                ],
                componentBindings: [],
              },
            ],
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "edge-1",
          source: "webapp-1",
          target: "page-login",
          type: "connection",
          sourceHandle: "public-in",
          targetHandle: "page-in",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const routerModel = createStubChatModel();
    vi.spyOn(routerModel, "invoke").mockResolvedValueOnce(
      new AIMessageChunk({
        content: JSON.stringify({
          route: "DIRECT_CANVAS_EDIT",
          targetDomains: ["webPage"],
          resolvedInstruction: "Fix the /login actions.",
        }),
      }),
    );

    let capturedPlannerUserPrompt = "";
    const builderModel = createMockBuilderChatModel({
      onStructured: (input) => {
        const msgs = extractMessagesArray(input);
        capturedPlannerUserPrompt = String(msgs[1]?.content ?? "");
        return {
          isValid: true,
          needsClarification: true,
          clarificationMessage:
            "`/login` is connected to `My Web App` (`public` zone), and `submitLogin` is missing `email`/`password` bindings and `onError` handling.\n\n### Proposed Plan\n1. Bind `email` and `password` localHooks to `submitLogin` and add `onSuccess`/`onError` steps.\n\nWould you like me to proceed this way?",
          steps: [],
        };
      },
      onToolsInvoke: () => new AIMessageChunk(""),
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    const state = makeTestState({
      projectId: "",
      convexUrl: "",
      messages: [new HumanMessage("fix the @/login actions")],
      referencedEntities: [{ kind: "node", id: "page-login", name: "/login", nodeType: "webPage" }],
      canvasStateContext: loginCanvas,
      canvasSnapshot: loginSnapshot,
    });

    const intentRes = await nodes.intentIdentifier(state, {});
    const canvasRes = await nodes.canvasAgent({ ...state, ...intentRes }, {});
    expect(capturedPlannerUserPrompt).toContain("Target WebPage Inspection & Audit");
    expect(capturedPlannerUserPrompt).toContain("submitLogin");
    expect(capturedPlannerUserPrompt).toContain("TARGETED AUDIT FINDINGS");
    expect(String(canvasRes.messages[0]?.content)).toContain("### Proposed Plan");
    expect(String(canvasRes.messages[0]?.content)).toContain("Would you like me to proceed this way?");
  });

  it("enforces the 5-step plan-draft -> revision -> re-draft -> approve -> implement loop for underspecified UI requests", async () => {
    const loginCanvas =
      "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page-login`, type: `webPage`] route=/login";
    const loginSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          nodeId: "page-login",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "/login",
            route: "/login",
            accessType: "public",
            sections: [
              {
                id: "sec-main",
                name: "Main Content",
                localHooks: [
                  { id: "h1", name: "email", hookType: "useState" },
                  { id: "h2", name: "password", hookType: "useState" },
                ],
                actions: [
                  {
                    id: "act-submit",
                    name: "handleSubmit",
                    event: "submit",
                    actionSteps: [{ id: "s1", order: 1, type: "auth", authOperation: "signInWithEmail" }],
                  },
                ],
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

    const initialPlan = [
      "Existing actions on `/login`: `handleSubmit` (`submit`).",
      "",
      "### Proposed Plan",
      "1. Add a **Remember Me** checkbox (`rememberMe` local hook + `handleRememberMeChange`).",
      "2. Add a **Forgot Password** link navigating to `/forgot-password`.",
      "3. Add a **Google Sign-In** button calling `auth.signInSocial`.",
      "",
      "Would you like me to proceed this way?",
    ].join("\n");

    const revisedPlan = [
      "Updated the plan per your feedback:",
      "",
      "### Proposed Plan",
      "1. Add a **Remember Me** checkbox (`rememberMe` local hook + `handleRememberMeChange`).",
      "2. Add a **Forgot Password** link navigating to `/forgot-password`.",
      "3. Skip Google Sign-In and add a **Terms & Conditions** checkbox instead.",
      "",
      "Would you like me to proceed this way?",
    ].join("\n");

    const routerModel = createStubChatModel();
    vi.spyOn(routerModel, "invoke")
      // Turn 1: "add new UI components to @/login" -> DIRECT_CANVAS_EDIT
      .mockResolvedValueOnce(
        new AIMessageChunk({
          content: JSON.stringify({
            route: "DIRECT_CANVAS_EDIT",
            targetDomains: ["webPage"],
            resolvedInstruction: "Add new UI components to /login.",
          }),
        }),
      )
      // Turn 2 (revision): even if LLM leans CONFIRM_ASSISTANT_PROPOSAL, programmatic guard downgrades to DIRECT_CANVAS_EDIT
      .mockResolvedValueOnce(
        new AIMessageChunk({
          content: JSON.stringify({
            route: "CONFIRM_ASSISTANT_PROPOSAL",
            targetDomains: ["webPage"],
            resolvedInstruction: "Skip Google Sign-In and add a Terms checkbox instead.",
          }),
        }),
      )
      // Turn 3 (approval): "plan is ok" -> CONFIRM_ASSISTANT_PROPOSAL
      .mockResolvedValueOnce(
        new AIMessageChunk({
          content: JSON.stringify({
            route: "CONFIRM_ASSISTANT_PROPOSAL",
            targetDomains: ["webPage"],
          }),
        }),
      );

    const allowClarificationFlags: boolean[] = [];
    let builderToolsCalled = false;
    const builderModel = createMockBuilderChatModel({
      onStructured: (input) => {
        const msgs = extractMessagesArray(input);
        const sys = String(msgs[0]?.content ?? "");
        const user = String(msgs[1]?.content ?? "");
        const allowClarification = sys.includes("AMBIGUITY & PLAN PROPOSAL");
        allowClarificationFlags.push(allowClarification);
        if (!allowClarification) {
          return {
            isValid: true,
            needsClarification: false,
            steps: [
              {
                title: "Add Remember Me, Forgot Password, and Terms checkbox on /login",
                operation: "update",
                target: "/login",
              },
            ],
          };
        }
        const isRevision = user.includes("Skip Google Sign-In");
        return {
          isValid: true,
          needsClarification: true,
          clarificationMessage: isRevision ? revisedPlan : initialPlan,
          steps: [],
        };
      },
      onToolsInvoke: () => {
        builderToolsCalled = true;
        return new AIMessageChunk({
          content: "",
          tool_calls: [
            {
              id: "tc_login_ui",
              name: "upsert_web_page_component",
              args: { webPageNodeId: "page-login", component: "checkbox", name: "RememberMeCheckbox" },
            },
          ],
        });
      },
    });

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    // Turn 1: User asks underspecified UI request -> drafts Proposed Plan (no tools executed, does not bypass via single-slice fast path)
    const turn1State = makeTestState({
      projectId: "",
      convexUrl: "",
      messages: [new HumanMessage("add new UI components to @/login")],
      referencedEntities: [{ kind: "node", id: "page-login", name: "/login", nodeType: "webPage" }],
      canvasStateContext: loginCanvas,
      canvasSnapshot: loginSnapshot,
    });
    const turn1Intent = await nodes.intentIdentifier(turn1State, {});
    const turn1Canvas = await nodes.canvasAgent({ ...turn1State, ...turn1Intent }, {});
    expect(builderToolsCalled).toBe(false);
    expect(allowClarificationFlags).toEqual([true]);
    expect(String(turn1Canvas.messages[0]?.content)).toContain("### Proposed Plan");
    expect(String(turn1Canvas.messages[0]?.content)).toContain("Google Sign-In");

    // Turn 2: User suggests changes -> re-analyzes and drafts UPDATED Proposed Plan (still no tools executed!)
    const turn2State = makeTestState({
      projectId: "",
      convexUrl: "",
      messages: [
        ...turn1State.messages,
        ...turn1Canvas.messages,
        new HumanMessage("Skip Google Sign-In and add a Terms checkbox instead"),
      ],
      referencedEntities: [{ kind: "node", id: "page-login", name: "/login", nodeType: "webPage" }],
      canvasStateContext: loginCanvas,
      canvasSnapshot: loginSnapshot,
      activeBuilder: turn1Canvas.activeBuilder ?? "",
    });
    const turn2Intent = await nodes.intentIdentifier(turn2State, {});
    expect(turn2Intent.directCanvasEdit).toBe(true);
    expect(turn2Intent.activeSpecialistTask).toBeNull();
    const turn2Canvas = await nodes.canvasAgent({ ...turn2State, ...turn2Intent }, {});
    expect(builderToolsCalled).toBe(false);
    expect(allowClarificationFlags).toEqual([true, true]);
    expect(String(turn2Canvas.messages[0]?.content)).toContain("Terms & Conditions");

    // Turn 3: User approves ("plan is ok") -> now implements!
    const turn3State = makeTestState({
      projectId: "",
      convexUrl: "",
      messages: [
        ...turn2State.messages,
        ...turn2Canvas.messages,
        new HumanMessage("plan is ok"),
      ],
      referencedEntities: [{ kind: "node", id: "page-login", name: "/login", nodeType: "webPage" }],
      canvasStateContext: loginCanvas,
      canvasSnapshot: loginSnapshot,
      activeBuilder: turn2Canvas.activeBuilder ?? "",
    });
    const turn3Intent = await nodes.intentIdentifier(turn3State, {});
    expect(turn3Intent.activeSpecialistTask?.instruction).toContain("Confirmed Assistant Proposal:");
    expect(turn3Intent.activeSpecialistTask?.instruction).toContain("Terms & Conditions");
    const turn3Canvas = await nodes.canvasAgent({ ...turn3State, ...turn3Intent }, {});
    expect(allowClarificationFlags).toEqual([true, true, false]);
    expect(builderToolsCalled).toBe(true);
    expect((turn3Canvas.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_web_page_component",
    );
  });
});
