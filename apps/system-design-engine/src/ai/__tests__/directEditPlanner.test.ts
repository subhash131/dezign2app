import { describe, expect, it } from "vitest";
import { AIMessage } from "@langchain/core/messages";
import type { SupportedChatModel } from "../llmFactory";
import {
  finalizeDirectEditStepsAfterVerify,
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
});
