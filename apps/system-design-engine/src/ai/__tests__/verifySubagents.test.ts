import { describe, expect, it, vi } from "vitest";
import { AIMessageChunk, type BaseMessage } from "@langchain/core/messages";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ChatResult } from "@langchain/core/outputs";
import type { Runnable } from "@langchain/core/runnables";
import {
  formatActionStepSummary,
  formatWebPageActionConfigSummary,
  formatWebPageSectionTraversal,
} from "../tools/canvasQuery";
import {
  extractAuthAndPlatformVerificationData,
  extractBackendServiceVerificationData,
  extractDataAndRealtimeVerificationData,
  extractWebPageVerificationData,
  planVerifySubagents,
  runVerificationSubagents,
} from "../agent/nodes/verifySubagents";
import { routeAfterVerify } from "../agent/router";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import type { FetchedCanvasElements } from "../utils";

class MockVerifyChatModel extends BaseChatModel {
  private lastBoundToolName = "extract";

  constructor(private readonly structuredResult: Record<string, unknown>) {
    super({});
  }

  _llmType(): string {
    return "mock-verify";
  }

  bindTools(
    tools: BindToolsInput[],
  ): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
    const first = tools[0];
    if (first && typeof first === "object" && "function" in first && first.function && typeof first.function === "object" && "name" in first.function) {
      this.lastBoundToolName = String(first.function.name || "extract");
    }
    return this;
  }

  async _generate(
    _messages: BaseMessage[],
    _options: this["ParsedCallOptions"],
    _runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> {
    const msg = new AIMessageChunk({
      content: JSON.stringify(this.structuredResult),
      tool_calls: [
        {
          id: "mock_tc",
          name: this.lastBoundToolName,
          args: this.structuredResult,
        },
      ],
    });
    return { generations: [{ text: "", message: msg }] };
  }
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

function makeSnapshot(): FetchedCanvasElements {
  return {
    rawNodes: [
      {
        nodeId: "page-login",
        type: "webPage",
        position: { x: 0, y: 0 },
        data: {
          label: "/login",
          route: "/login",
          accessType: "public",
          zoneId: "public",
          requireAuth: false,
          isAuthPage: true,
          renderMode: "client",
          sections: [
            {
              id: "sec-login",
              name: "LoginSection",
              renderMode: "client",
              localHooks: [
                {
                  id: "hook-email",
                  name: "email",
                  hookType: "useState",
                  valueType: "string",
                  setterName: "setEmail",
                },
              ],
              stateObjects: [],
              componentBindings: [
                {
                  id: "comp-email",
                  name: "EmailInput",
                  componentType: "input",
                  valueStateName: "email",
                  valueSourceType: "local",
                  actionId: "act-set-email",
                  actionName: "setEmail",
                  triggerEvent: "change",
                },
              ],
              actions: [
                {
                  id: "act-set-email",
                  name: "setEmail",
                  event: "change",
                  timingConfig: { mode: "debounce", delayMs: 150 },
                  eventHandlerConfig: {
                    preventDefault: false,
                    defaultTargetRef: "target",
                  },
                  actionSteps: [
                    (() => {
                      const step = {
                        id: "step-hook-email",
                        order: 1,
                        type: "hook_call" as const,
                        hookId: "hook-email",
                        hookName: "email",
                        hookCallMode: "setter" as const,
                        hookSetterName: "setEmail",
                        hookValueSource: {
                          kind: "event_target" as const,
                          targetRef: "target" as const,
                          propPath: "value",
                        },
                      };
                      Object.assign(step, { hookScope: "section" });
                      return step;
                    })(),
                  ],
                },
                {
                  id: "act-signin",
                  name: "signInAction",
                  event: "click",
                  actionSteps: [
                    (() => {
                      const navStep = {
                        id: "step-nav-chat",
                        order: 1,
                        type: "navigation" as const,
                        targetRoute: "/chat",
                      };
                      Object.assign(navStep, { navigationType: "router" });
                      const step = {
                        id: "step-auth-signin",
                        order: 2,
                        type: "auth" as const,
                        authOperation: "signInWithEmail" as const,
                        onSuccessSteps: [navStep],
                        onErrorSteps: [
                          {
                            id: "step-err-hook",
                            order: 1,
                            type: "hook_call" as const,
                            hookName: "error",
                            hookCallMode: "setter" as const,
                            hookSetterName: "setError",
                            hookValueSource: {
                              kind: "literal" as const,
                              value: "Invalid credentials",
                            },
                          },
                        ],
                      };
                      Object.assign(step, {
                        authEmailSource: { kind: "local_hook", hookName: "email" },
                        authPasswordSource: { kind: "local_hook", hookName: "password" },
                      });
                      return step;
                    })(),
                  ],
                },
              ],
            },
          ],
        },
      },
      {
        nodeId: "svc-api",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "ChatService", port: 3001 },
      },
      {
        nodeId: "auth-main",
        type: "auth",
        position: { x: 0, y: 0 },
        data: { label: "BetterAuth", framework: "better-auth", plugins: ["organization"] },
      },
      {
        nodeId: "db-main",
        type: "database",
        position: { x: 0, y: 0 },
        data: {
          label: "MainDB",
          dbType: "relational",
          entities: [{ id: "ent-user", name: "user", columns: [{ name: "id" }] }],
        },
      },
    ],
    rawEdges: [
      {
        edgeId: "e1",
        type: "connection",
        source: "auth-main",
        target: "svc-api",
        sourceHandle: "auth-out",
        targetHandle: "auth-in",
      },
    ],
    endpoints: [
      {
        id: "ep-chats",
        nodeId: "svc-api",
        name: "/api/chats",
        type: "GET",
        requireAuth: true,
        pipelineSteps: [
          { id: "s1", name: "Verify Auth", type: "auth_verify" },
          { id: "s2", name: "Query DB", type: "db_operation" },
          { id: "s3", name: "Return", type: "return_response" },
        ],
      },
    ],
    events: [],
    identityProviders: [],
    testCases: [],
  };
}

describe("WebPageEventConfig extraction & verification subagents", () => {
  it("formats WebPageEventConfig actionSteps (hook_call, auth nested steps, condition, try_catch) and configs", () => {
    const hookSummary = formatActionStepSummary({
      type: "hook_call",
      hookName: "email",
      hookScope: "section",
      hookCallMode: "setter",
      hookSetterName: "setEmail",
      hookValueSource: { kind: "event_target", targetRef: "target", propPath: "value" },
    });
    expect(hookSummary).toContain("hook_call[section](setEmail(e.target.value))");

    const authSummary = formatActionStepSummary({
      type: "auth",
      authOperation: "signInWithEmail",
      authEmailSource: { kind: "local_hook", hookName: "email" },
      authPasswordSource: { kind: "local_hook", hookName: "password" },
      onSuccessSteps: [{ type: "navigation", targetRoute: "/chat", navigationType: "router" }],
      onErrorSteps: [{ type: "notification", notifyLevel: "error", notifyMessage: "Failed" }],
    });
    expect(authSummary).toContain("email=hook.email");
    expect(authSummary).toContain("onSuccess=[navigation(/chat [router])]");
    expect(authSummary).toContain('onError=[notification(error: "Failed")]');

    const cfgSummary = formatWebPageActionConfigSummary({
      mountConfig: { strategy: "ssr", cacheMode: "revalidate" },
      timingConfig: { mode: "debounce", delayMs: 250 },
      eventHandlerConfig: { preventDefault: true, defaultTargetRef: "target" },
    });
    expect(cfgSummary).toContain("mount={strategy:ssr,cache:revalidate}");
    expect(cfgSummary).toContain("timing={debounce:250ms}");
    expect(cfgSummary).toContain("handler={preventDefault,ref:target}");
  });

  it("extracts full WebPage sections, localHooks, components, and WebPageEventConfig steps", () => {
    const snapshot = makeSnapshot();
    const extracted = extractWebPageVerificationData(snapshot);
    expect(extracted).toContain('WebPage "/login" (id="page-login"');
    expect(extracted).toContain('Section "LoginSection" (id="sec-login"');
    expect(extracted).toContain('localHooks: email:useState(id="hook-email", setter=setEmail, valueType=string)');
    expect(extracted).toContain("hook_call[section](setEmail(e.target.value))");
    expect(extracted).toContain("onSuccess=[navigation(/chat [router])]");

    const traversal = formatWebPageSectionTraversal(
      snapshot.rawNodes.map((n) => ({ id: n.nodeId, type: n.type, data: n.data })),
      snapshot.rawEdges,
    );
    expect(traversal).toContain("timing={debounce:150ms}");
    expect(traversal).toContain("hook_call[section](setEmail(e.target.value))");

    expect(extractBackendServiceVerificationData(snapshot)).toContain("GET /api/chats");
    expect(extractAuthAndPlatformVerificationData(snapshot)).toContain('auth "BetterAuth"');
    expect(extractDataAndRealtimeVerificationData(snapshot)).toContain("user(cols=1)");
  });

  it("plans only relevant verification subagents for targeted edits and runs them cleanly", async () => {
    const snapshot = makeSnapshot();

    const targetedKinds = planVerifySubagents({
      snapshot,
      recentToolNames: ["upsert_web_page_action"],
      isDirectCanvasEdit: true,
      latestUserMessage: "Fix the setEmail action mapping on /login LoginSection",
    });
    expect(targetedKinds).toEqual(["webPageTraversal"]);

    const fullKinds = planVerifySubagents({
      snapshot,
      recentToolNames: [],
      isDirectCanvasEdit: false,
      latestUserMessage: "Build the full app",
    });
    expect(fullKinds).toEqual([
      "webPageTraversal",
      "backendServiceTraversal",
      "authAndPlatformTraversal",
      "dataAndRealtimeTraversal",
    ]);

    const mockLlm = new MockVerifyChatModel({
      extractedFacts: [
        "LoginSection has localHook email with setter setEmail",
        "Action setEmail[change] executes hook_call[section](setEmail(e.target.value))",
      ],
      gaps: [],
      summary: "setEmail is properly wired to LoginSection local email hook.",
    });

    const result = await runVerificationSubagents({
      llm: mockLlm,
      config: {},
      snapshot,
      recentToolNames: ["upsert_web_page_action"],
      recentToolOutput: '{"ok":true}',
      isDirectCanvasEdit: true,
      latestUserMessage: "Fix the setEmail action mapping on /login LoginSection",
      approvedPlanContent: "",
    });

    expect(result.reports).toHaveLength(1);
    expect(result.subagentGaps).toEqual([]);
    expect(result.extractedContextBlock).toContain("WebPage & Event Config Verifier");
    expect(result.extractedContextBlock).toContain("hook_call[section](setEmail(e.target.value))");
  });

  it("routes failed verification results back to architectOrchestrator (and never mutates)", () => {
    const failedPlanState = makeTestState({
      directCanvasEdit: false,
      verificationResult: {
        passed: false,
        canRetry: true,
        missingItems: ["Missing /chat route"],
        auditWarnings: [],
        summary: "Found 1 gap",
      },
    });

    expect(routeAfterVerify(failedPlanState)).toBe("architectOrchestrator");

    const passedPlanState = makeTestState({
      directCanvasEdit: false,
      verificationResult: {
        passed: true,
        canRetry: false,
        missingItems: [],
        auditWarnings: [],
        summary: "All verified",
      },
    });

    expect(routeAfterVerify(passedPlanState)).toBe("summarizeAgent");
  });
});
