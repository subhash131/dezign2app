import { describe, expect, it, vi } from "vitest";
import { AIMessage, AIMessageChunk, BaseMessage, HumanMessage } from "@langchain/core/messages";
import { ChatOpenAICompletions } from "@langchain/openai";
import { createAgentNodes } from "../agent/nodes";
import {
  isAssistantDesignProposalMessage,
  isConfirmationProceedReply,
  resolveProposalConfirmationContext,
} from "../agent/proposalConfirmation";
import {
  analyzeWebPageAdditionConversation,
  isWebPageAccessClarificationPrompt,
} from "../agent/webpageClarification";
import { isComponentClarificationQuestion } from "../agent/componentClarification";
import { getEffectiveUserRequestText } from "../agent/nodes/verify";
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

describe("proposalConfirmation flow", () => {
  const loginProposalText = [
    "Short answer: The `/login` page is wired to the public zone, but it only has an `inputText` hook and no auth form or `signInEmail` action.",
    "",
    "### Proposed Design & Flow",
    "- Add `email` and `password` inputs plus `isSubmitting` / `error` state on `/login`.",
    "- Add a Submit button bound to a `signInEmail` Better Auth action (`type: \"auth\"`).",
    "- On success, navigate to `/chat`; keep `/login` in the `public` zone.",
    "",
    "Would you like me to proceed this way?",
  ].join("\n");

  it("instructs chatAgent to propose a concrete design/flow and ask 'Would you like me to proceed this way?'", () => {
    const prompt = buildChatAssistantPrompt("Canvas has /login");
    expect(prompt).toContain("Would you like me to proceed this way?");
    expect(prompt).toContain("NEVER end with open-ended prompts");
    expect(prompt).toContain("delegate_to_canvas_subagents");
  });

  it("detects confirmation replies and resolves assistant proposal context without false-triggering clarification prompts", () => {
    expect(isConfirmationProceedReply("yes proceed")).toBe(true);
    expect(isConfirmationProceedReply("Yes, please go ahead")).toBe(true);
    expect(isConfirmationProceedReply("proceed this way")).toBe(true);
    expect(isConfirmationProceedReply("no, use OAuth instead")).toBe(false);
    expect(isConfirmationProceedReply("is login good?")).toBe(false);

    expect(isAssistantDesignProposalMessage(loginProposalText)).toBe(true);
    expect(isWebPageAccessClarificationPrompt(loginProposalText)).toBe(false);
    expect(isComponentClarificationQuestion(loginProposalText)).toBe(false);
    expect(
      isAssistantDesignProposalMessage(
        "Should this page be public or private?",
      ),
    ).toBe(false);

    const messages = [
      new HumanMessage("is login good?"),
      new AIMessage(loginProposalText),
      new HumanMessage("yes proceed"),
    ];

    const ctx = resolveProposalConfirmationContext(messages);
    expect(ctx).not.toBeNull();
    expect(ctx?.confirmationText).toBe("yes proceed");
    expect(ctx?.initiatingUserText).toBe("is login good?");
    expect(ctx?.effectiveInstruction).toContain("signInEmail");
    expect(ctx?.effectiveInstruction).toContain("is login good?");

    const webPageAnalysis = analyzeWebPageAdditionConversation(
      messages,
      "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page_login`, type: `webPage`] route=/login",
    );
    expect(webPageAnalysis.status).toBe("not_applicable");

    const effectiveVerifyText = getEffectiveUserRequestText(messages);
    expect(effectiveVerifyText).toContain("is login good?");
    expect(effectiveVerifyText).toContain("[AI proposed design/flow]:");
    expect(effectiveVerifyText).toContain("signInEmail");
    expect(effectiveVerifyText).toContain("[User confirmation]: yes proceed");
  });

  it("routes 'yes proceed' after an Architecture Assistant proposal to DIRECT_CANVAS_EDIT and executes canvas tools using the proposed design/flow", async () => {
    const routerModel = createStubChatModel();
    vi.spyOn(routerModel, "invoke").mockResolvedValue(
      new AIMessageChunk({
        content: JSON.stringify({
          route: "APPROVE_PLAN",
          targetDomains: ["webPage", "auth"],
        }),
      }),
    );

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

    const nodes = createAgentNodes({
      router: routerModel,
      chat: routerModel,
      verifier: routerModel,
      planner: routerModel,
      builder: builderModel,
    });

    const messages = [
      new HumanMessage("is login good?"),
      new AIMessage(loginProposalText),
      new HumanMessage("yes proceed"),
    ];

    const state = makeTestState({
      messages,
      canvasStateContext:
        "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page_login`, type: `webPage`] route=/login",
      implementationPlan: { content: "Old plan", status: "approved" },
    });

    const intentRes = await nodes.intentIdentifier(state, {});
    expect(intentRes.directCanvasEdit).toBe(true);
    expect(intentRes.intent).toBe("EDIT_SYSTEM");
    expect(routeAfterIntent({ ...state, ...intentRes })).toBe("canvasAgent");

    const canvasRes = await nodes.canvasAgent({ ...state, ...intentRes }, {});
    expect(plannerUserPrompt).toContain("Proposed Design & Flow:");
    expect(plannerUserPrompt).toContain("signInEmail");
    expect(builderInvokedWithTools).toBe(true);
    expect((canvasRes.messages[0] as AIMessage).tool_calls?.[0]?.name).toBe(
      "upsert_web_page_section",
    );

    // Ensure shouldContinue does NOT jump to verifyAgent on a directCanvasEdit text-only response
    // even when an older implementationPlan happens to be in "approved" status.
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
});
