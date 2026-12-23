import { describe, expect, it } from "vitest";
import { AIMessage } from "@langchain/core/messages";
import type { SupportedChatModel } from "../llmFactory";
import {
  DIRECT_EDIT_BATCH_SIZE,
  finalizeDirectEditStepsAfterVerify,
  formatDirectEditPlanDirective,
  getActiveDirectEditBatch,
  planDirectCanvasEdit,
  reconcileDirectEditStepsWithToolOutcomes,
} from "../agent/directEditPlanner";

function makeStructuredMockLlm(payload: unknown): SupportedChatModel {
  return {
    withStructuredOutput: () => ({
      invoke: async () => ({
        raw: new AIMessage(JSON.stringify(payload)),
        parsed: payload,
      }),
    }),
  } as unknown as SupportedChatModel;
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
        content: 'Added action "signInEmail" (submit) on WebPage "/login"',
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
      { id: "s4", order: 4, title: "Bind email/password hooks to signInEmail action", operation: "update" as const, target: "/login", status: "pending" as const },
      { id: "s5", order: 5, title: "Wire onClick to signInEmail action", operation: "wire" as const, target: "/login", status: "pending" as const },
    ];
    const afterPartialEmailSection = reconcileDirectEditStepsWithToolOutcomes(loginSteps, [
      {
        name: "upsert_web_page_section",
        status: "success",
        content: 'Updated section "EmailInput" on WebPage "/login" with localHooks=[email], actions=[signInEmail], componentBindings=[]',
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
});
