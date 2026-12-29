import { describe, expect, it } from "vitest";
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
import type { SupportedChatModel } from "../llmFactory";
import {
  DIRECT_EDIT_BATCH_SIZE,
  finalizeDirectEditStepsAfterVerify,
  formatDirectEditPlanDirective,
  getActiveDirectEditBatch,
  planDirectCanvasEdit,
  reconcileDirectEditStepsWithToolOutcomes,
} from "../agent/directEditPlanner";

function makeStructuredMockLlm(
  payloadOrFn:
    | Record<string, unknown>
    | ((msgs: BaseMessage[]) => Record<string, unknown>),
): SupportedChatModel {
  class MockStructuredChatModel extends BaseChatModel {
    private lastBoundToolName = "extract";
    constructor() {
      super({});
    }
    _llmType(): string {
      return "mock-direct-edit";
    }
    bindTools(
      tools: BindToolsInput[],
    ): Runnable<BaseLanguageModelInput, AIMessageChunk, BaseChatModelCallOptions> {
      const first = tools[0];
      if (
        first &&
        typeof first === "object" &&
        "function" in first &&
        first.function &&
        typeof first.function === "object" &&
        "name" in first.function
      ) {
        this.lastBoundToolName = String(first.function.name || "extract");
      }
      return this;
    }
    async _generate(
      messages: BaseMessage[],
      _options: this["ParsedCallOptions"],
      _runManager?: CallbackManagerForLLMRun,
    ): Promise<ChatResult> {
      const parsed =
        typeof payloadOrFn === "function" ? payloadOrFn(messages) : payloadOrFn;
      const msg = new AIMessageChunk({
        content: JSON.stringify(parsed),
        tool_calls: [
          {
            id: "mock_tc",
            name: this.lastBoundToolName,
            args: parsed,
          },
        ],
      });
      return { generations: [{ text: "", message: msg }] };
    }
  }
  return new MockStructuredChatModel();
}

describe("directEditPlanner", () => {
  it("bounces back with validationMessage when request is invalid against canvas state", async () => {
    const llm = makeStructuredMockLlm({
      isValid: false,
      validationMessage: 'Section "Page Content" was not found on layout.',
      steps: [],
    });

    const result = await planDirectCanvasEdit({
      llm,
      userMessage: "move the sidebar from Page Content to main",
      liveCanvasContext: "WebPage: layout",
    });

    expect(result.isValid).toBe(false);
    expect(result.validationMessage).toContain("Page Content");
    expect(result.steps).toEqual([]);
  });

  it("plans ordered steps and reconciles completion across tool executions", async () => {
    const llm = makeStructuredMockLlm({
      isValid: true,
      steps: [
        { title: 'Create "main" section if missing', operation: "create", target: "main" },
        { title: 'Add Sidebar & toggleSidebar to "main"', operation: "create", target: "main" },
        {
          title: 'Remove Sidebar & toggleSidebar from "Page Content"',
          operation: "delete",
          target: "Page Content",
        },
      ],
    });

    const plan = await planDirectCanvasEdit({
      llm,
      userMessage: "move sidebar from Page Content to main",
      liveCanvasContext: "WebPage: layout",
    });

    expect(plan.isValid).toBe(true);
    expect(plan.steps).toHaveLength(3);
    expect(plan.steps[0]?.status).toBe("in_progress");
    expect(plan.steps[1]?.status).toBe("pending");
    expect(plan.steps[2]?.status).toBe("pending");

    const afterCreate = reconcileDirectEditStepsWithToolOutcomes(plan.steps, [
      {
        name: "upsert_web_page_section",
        status: "success",
        content: 'Updated section "main" on layout with Sidebar and toggleSidebar',
      },
    ]);
    expect(afterCreate[0]?.status).toBe("done");
    expect(afterCreate[1]?.status).toBe("done");
    expect(afterCreate[2]?.status).toBe("in_progress");

    const afterDelete = reconcileDirectEditStepsWithToolOutcomes(afterCreate, [
      {
        name: "remove_web_page_component",
        status: "success",
        content: 'Removed Sidebar from section "Page Content"',
      },
    ]);
    expect(afterDelete[2]?.status).toBe("done");

    const finalizedFail = finalizeDirectEditStepsAfterVerify(afterCreate, {
      passed: false,
      canRetry: false,
    });
    expect(finalizedFail[2]?.status).toBe("failed");

    const finalizedPass = finalizeDirectEditStepsAfterVerify(afterCreate, {
      passed: true,
      canRetry: false,
    });
    expect(finalizedPass.every((s) => s.status === "done")).toBe(true);
  });

  it("does not prematurely mark auth-page UI/redirect/error/theme steps done from unrelated tools", () => {
    const steps = [
      { id: "step-1", order: 1, title: "Add SignInForm component to Main Content", operation: "create" as const, target: "/login", status: "in_progress" as const },
      { id: "step-2", order: 2, title: "Bind email and password to local state", operation: "create" as const, target: "/login", status: "pending" as const },
      { id: "step-3", order: 3, title: "Add success redirect to /chat", operation: "update" as const, target: "/login", status: "pending" as const },
      { id: "step-4", order: 4, title: "Add error handling to display auth errors", operation: "update" as const, target: "/login", status: "pending" as const },
      { id: "step-5", order: 5, title: "Apply theme styling to form", operation: "update" as const, target: "/login", status: "pending" as const },
    ];

    const afterAuthNode = reconcileDirectEditStepsWithToolOutcomes(steps, [
      {
        name: "upsert_auth_node",
        status: "success",
        content: '{"ok":true,"redirects":{"signInPageUrl":"/login"}}',
      },
    ]);
    expect(afterAuthNode.every((s) => s.status !== "done")).toBe(true);

    const afterBareAction = reconcileDirectEditStepsWithToolOutcomes(steps, [
      {
        name: "add_web_page_action",
        status: "success",
        content: 'Added action "signInWithEmail" (submit) on WebPage "/login"',
      },
    ]);
    expect(afterBareAction[1]?.status).not.toBe("done");
    expect(afterBareAction[2]?.status).not.toBe("done");
    expect(afterBareAction[3]?.status).not.toBe("done");
    expect(afterBareAction[4]?.status).not.toBe("done");

    const loginSteps = [
      { id: "s1", order: 1, title: "Add EmailInput component with email hook", operation: "create" as const, target: "/login", status: "in_progress" as const },
      { id: "s2", order: 2, title: "Add PasswordInput component with password hook", operation: "create" as const, target: "/login", status: "pending" as const },
      { id: "s3", order: 3, title: "Add SignInButton component", operation: "create" as const, target: "/login", status: "pending" as const },
      { id: "s4", order: 4, title: "Bind email/password hooks to signInWithEmail action", operation: "update" as const, target: "/login", status: "pending" as const },
      { id: "s5", order: 5, title: "Wire onClick to signInWithEmail action", operation: "wire" as const, target: "/login", status: "pending" as const },
    ];
    const afterPartialEmailSection = reconcileDirectEditStepsWithToolOutcomes(loginSteps, [
      {
        name: "upsert_web_page_section",
        status: "success",
        content: 'Updated section "EmailInput" on WebPage "/login" with localHooks=[email], actions=[signInWithEmail], componentBindings=[]',
      },
    ]);
    expect(afterPartialEmailSection[0]?.status).not.toBe("done");
    expect(afterPartialEmailSection[1]?.status).not.toBe("done");
    expect(afterPartialEmailSection[2]?.status).not.toBe("done");
    expect(afterPartialEmailSection[4]?.status).not.toBe("done");
  });

  it("supports >10 steps and slices execution into batches of 10 until all steps complete", async () => {
    const rawSteps = Array.from({ length: 14 }, (_, idx) => ({
      title: `Step item ${idx + 1}`,
      operation: "create" as const,
      target: `/page-${idx + 1}`,
    }));
    const llm = makeStructuredMockLlm({ isValid: true, steps: rawSteps });
    const plan = await planDirectCanvasEdit({
      llm,
      userMessage: "build full multi-page flow",
      liveCanvasContext: "WebApp: app",
    });

    expect(plan.isValid).toBe(true);
    expect(plan.steps).toHaveLength(14);

    const batch1 = getActiveDirectEditBatch(plan.steps);
    expect(batch1.activeBatch).toHaveLength(DIRECT_EDIT_BATCH_SIZE);
    expect(batch1.queuedCount).toBe(4);
    expect(batch1.totalRemaining).toBe(14);

    const directive1 = formatDirectEditPlanDirective(plan.steps);
    expect(directive1).toContain("CURRENT BATCH (10 of 14 remaining steps — 4 more queued");
    expect(directive1).toContain("Step item 10");
    expect(directive1).not.toContain("Step item 11");

    const afterBatch1 = plan.steps.map((s, idx) =>
      idx < 10 ? { ...s, status: "done" as const } : s,
    );
    const batch2 = getActiveDirectEditBatch(afterBatch1);
    expect(batch2.activeBatch).toHaveLength(4);
    expect(batch2.queuedCount).toBe(0);
    expect(batch2.completedSteps).toHaveLength(10);

    const directive2 = formatDirectEditPlanDirective(afterBatch1);
    expect(directive2).toContain("REMAINING STEPS (4 of 14):");
    expect(directive2).toContain("Completed so far: 10/14 step(s).");
    expect(directive2).toContain("Step item 11");
    expect(directive2).toContain("Step item 14");
  });

  it("reconciles inspect steps via get_node_details and localHooks steps via upsert_web_page", () => {
    const steps = [
      {
        id: "step-1",
        order: 1,
        title: "Inspect /signup page current configuration",
        operation: "inspect" as const,
        target: "/signup",
        status: "in_progress" as const,
      },
      {
        id: "step-2",
        order: 2,
        title: "Add localHooks for form inputs (name, email, password, confirmPassword)",
        operation: "update" as const,
        target: "/signup",
        status: "pending" as const,
      },
      {
        id: "step-3",
        order: 3,
        title: "Add localHooks for UI state (isLoading, error, showPassword, success)",
        operation: "update" as const,
        target: "/signup",
        status: "pending" as const,
      },
    ];

    const afterInspect = reconcileDirectEditStepsWithToolOutcomes(steps, [
      {
        name: "get_node_details",
        content: JSON.stringify({
          id: "page-signup",
          route: "/signup",
          localHooks: [],
        }),
      },
    ]);

    expect(afterInspect.map((s) => s.status)).toEqual([
      "done",
      "in_progress",
      "pending",
    ]);

    const afterUpsert = reconcileDirectEditStepsWithToolOutcomes(afterInspect, [
      {
        name: "upsert_web_page",
        content: JSON.stringify({
          ok: true,
          nodeId: "page-signup",
          route: "/signup",
          localHooks: [
            { id: "h1", name: "name", hookType: "useState" },
            { id: "h2", name: "email", hookType: "useState" },
            { id: "h3", name: "password", hookType: "useState" },
            { id: "h4", name: "confirmPassword", hookType: "useState" },
            { id: "h5", name: "isLoading", hookType: "useState" },
            { id: "h6", name: "error", hookType: "useState" },
            { id: "h7", name: "showPassword", hookType: "useState" },
            { id: "h8", name: "success", hookType: "useState" },
          ],
          message: 'Updated WebPage "/signup" (/signup, access=public) [id=page-signup].',
        }),
      },
    ]);

    expect(afterUpsert.map((s) => s.status)).toEqual(["done", "done", "done"]);
  });

  it("proposes a plan and asks clarification for ambiguous direct edits when allowClarification is true, and executes when false", async () => {
    let capturedSystemPrompt = "";
    const llm = makeStructuredMockLlm((msgs) => {
      capturedSystemPrompt = String(msgs[0]?.content ?? "");
      return {
        isValid: true,
        needsClarification: true,
        clarificationMessage:
          "On `/signup`, please clarify which state variables and triggers to add.\n\n### Proposed Plan\n1. Add `onChange` `hook_call` handlers for `email` and `password`.\n\nWould you like me to proceed this way?",
        steps: [],
      };
    });

    const ambiguousResult = await planDirectCanvasEdit({
      llm,
      userMessage: "in @/signup add actions to handle the state variable updates",
      liveCanvasContext: "WebPage: /signup",
    });

    expect(capturedSystemPrompt).toContain("AMBIGUITY & PLAN PROPOSAL");
    expect(ambiguousResult.isValid).toBe(true);
    expect(ambiguousResult.needsClarification).toBe(true);
    expect(ambiguousResult.clarificationMessage).toContain("Would you like me to proceed this way?");
    expect(ambiguousResult.steps).toEqual([]);

    const confirmedLlm = makeStructuredMockLlm({
      isValid: true,
      needsClarification: true,
      clarificationMessage: "Should be ignored because allowClarification=false",
      steps: [
        {
          title: "Add onChange hook_call handlers on /signup",
          operation: "update",
          target: "/signup",
        },
      ],
    });

    const confirmedResult = await planDirectCanvasEdit({
      llm: confirmedLlm,
      userMessage: "Implement the proposed design/changes that the user just confirmed (\"proceed\").",
      liveCanvasContext: "WebPage: /signup",
      allowClarification: false,
    });

    expect(confirmedResult.isValid).toBe(true);
    expect(confirmedResult.needsClarification).toBeUndefined();
    expect(confirmedResult.steps).toHaveLength(1);
    expect(confirmedResult.steps[0]?.title).toContain("/signup");
  });

  it("instructs planner not to pause for clarification on lightweight webPage topology and reconciles get_webpage_* inspect steps", async () => {
    let capturedSystem = "";
    const llm = makeStructuredMockLlm((msgs) => {
      capturedSystem = String(msgs[0]?.content ?? "");
      return {
        isValid: true,
        needsClarification: false,
        steps: [
          {
            title: "Inspect /login hooks and sections",
            operation: "inspect",
            target: "/login",
          },
          {
            title: "Add hook_call actions for existing hooks on /login",
            operation: "update",
            target: "/login",
          },
        ],
      };
    });

    const plan = await planDirectCanvasEdit({
      llm,
      userMessage: "@/login add actions to update the hook state vars",
      liveCanvasContext: "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page-login`, type: `webPage`] route=/login",
    });

    expect(capturedSystem).toContain("LIGHTWEIGHT TOPOLOGY INDEX");
    expect(capturedSystem).toContain("get_webpage_hooks");
    expect(plan.isValid).toBe(true);
    expect(plan.needsClarification).toBeUndefined();
    expect(plan.steps).toHaveLength(2);

    const afterHookSliceInspect = reconcileDirectEditStepsWithToolOutcomes(
      plan.steps,
      [
        {
          name: "get_webpage_hooks",
          status: "success",
          content: "3 hooks on /login: email, password, showPassword",
        },
      ],
    );
    expect(afterHookSliceInspect[0]?.status).toBe("done");
    expect(afterHookSliceInspect[1]?.status).toBe("in_progress");
  });

  it("passes hydrated Target WebPage Inspection & Audit to planner and treats open-ended 'fix @/login actions' as requiring a proposed plan", async () => {
    let capturedSystem = "";
    let capturedUser = "";
    const llm = makeStructuredMockLlm((msgs) => {
      capturedSystem = String(msgs[0]?.content ?? "");
      capturedUser = String(msgs[1]?.content ?? "");
      return {
        isValid: true,
        needsClarification: true,
        clarificationMessage:
          "`/login` is connected to the `public` zone and currently has `email`/`password` `hook_call` actions.\n\n### Proposed Plan\n1. Add missing `onErrorSteps` notification on `signInWithEmail`.\n\nWould you like me to proceed this way?",
        steps: [],
      };
    });

    const result = await planDirectCanvasEdit({
      llm,
      userMessage: "fix the @/login actions",
      liveCanvasContext: "### EXISTING CANVAS NODES (1)\n- **/login** [id: `page-login`, type: `webPage`] route=/login",
      targetWebPageInspectionSummary:
        '### WEBPAGE SECTION TRAVERSAL (1)\nPage "/login" (page-login, access=public, zone=public)',
    });

    expect(capturedSystem).toContain('fix the @/login actions');
    expect(capturedUser).toContain("Target WebPage Inspection & Audit (live hydrated slices):");
    expect(capturedUser).toContain('Page "/login"');
    expect(result.needsClarification).toBe(true);
    expect(result.clarificationMessage).toContain("### Proposed Plan");
    expect(result.clarificationMessage).toContain("Would you like me to proceed this way?");
  });
});
