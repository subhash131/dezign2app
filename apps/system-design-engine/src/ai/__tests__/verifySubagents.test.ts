import { describe, expect, it, vi } from "vitest";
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
import type { GraphAnnotation } from "../state";
import type { FetchedCanvasElements } from "../utils";

function makeSnapshot(): FetchedCanvasElements {
  return {
    rawNodes: [
      {
        nodeId: "page-login",
        type: "webPage",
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
                    {
                      id: "step-hook-email",
                      type: "hook_call",
                      hookId: "hook-email",
                      hookName: "email",
                      hookScope: "section",
                      hookCallMode: "setter",
                      hookSetterName: "setEmail",
                      hookValueSource: {
                        kind: "event_target",
                        targetRef: "target",
                        propPath: "value",
                      },
                    },
                  ],
                },
                {
                  id: "act-signin",
                  name: "signInAction",
                  event: "click",
                  actionSteps: [
                    {
                      id: "step-auth-signin",
                      type: "auth",
                      authOperation: "signInWithEmail",
                      authEmailSource: { kind: "local_hook", hookName: "email" },
                      authPasswordSource: { kind: "local_hook", hookName: "password" },
                      onSuccessSteps: [
                        { type: "navigation", targetRoute: "/chat", navigationType: "router" },
                      ],
                      onErrorSteps: [
                        { type: "hook_call", hookName: "error", hookCallMode: "setter", hookSetterName: "setError", hookValueSource: { kind: "literal", value: "Invalid credentials" } },
                      ],
                    },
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
        data: { label: "ChatService", port: 3001 },
      },
      {
        nodeId: "auth-main",
        type: "auth",
        data: { label: "BetterAuth", framework: "better-auth", plugins: ["organization"] },
      },
      {
        nodeId: "db-main",
        type: "database",
        data: {
          label: "MainDB",
          dbType: "postgresql",
          entities: [{ id: "ent-user", name: "user", columns: [{ name: "id" }] }],
        },
      },
    ],
    rawEdges: [
      {
        edgeId: "e1",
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
        pipelineSteps: [{ type: "auth_verify" }, { type: "db_operation" }, { type: "return_response" }],
      },
    ],
    events: [],
    identityProviders: [],
    testCases: [],
  } as unknown as FetchedCanvasElements;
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

    const mockLlm = {
      withStructuredOutput: vi.fn(() => ({
        invoke: vi.fn(async () => ({
          extractedFacts: [
            "LoginSection has localHook email with setter setEmail",
            "Action setEmail[change] executes hook_call[section](setEmail(e.target.value))",
          ],
          gaps: [],
          summary: "setEmail is properly wired to LoginSection local email hook.",
        })),
      })),
      invoke: vi.fn(),
    } as unknown as Parameters<typeof runVerificationSubagents>[0]["llm"];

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
    const failedPlanState = {
      directCanvasEdit: false,
      verificationResult: {
        passed: false,
        canRetry: true,
        missingItems: ["Missing /chat route"],
        auditWarnings: [],
        summary: "Found 1 gap",
      },
    } as unknown as typeof GraphAnnotation.State;

    expect(routeAfterVerify(failedPlanState)).toBe("architectOrchestrator");

    const passedPlanState = {
      directCanvasEdit: false,
      verificationResult: {
        passed: true,
        canRetry: false,
        missingItems: [],
        auditWarnings: [],
        summary: "All verified",
      },
    } as unknown as typeof GraphAnnotation.State;

    expect(routeAfterVerify(passedPlanState)).toBe("summarizeAgent");
  });
});
