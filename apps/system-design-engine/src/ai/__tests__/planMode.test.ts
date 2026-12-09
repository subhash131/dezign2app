import { describe, expect, it } from "vitest";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { routeAfterIntent, shouldContinue } from "../agent/router";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../state";

function makeState(
  overrides: Partial<typeof GraphAnnotation.State>,
): typeof GraphAnnotation.State {
  return {
    messages: [new HumanMessage("build a todo app")],
    projectId: "proj-1",
    convexUrl: "",
    token: "",
    viewportCenter: { x: 0, y: 0 },
    intent: "EDIT_SYSTEM",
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

describe("planMode routing", () => {
  it("routes directly to canvasAgent or chatAgent when planMode is false, bypassing Specs/Design", () => {
    expect(
      routeAfterIntent(
        makeState({ planMode: false, intent: "EDIT_SYSTEM" }),
      ),
    ).toBe("canvasAgent");

    expect(
      routeAfterIntent(
        makeState({ planMode: false, intent: "CREATE_SYSTEM" }),
      ),
    ).toBe("canvasAgent");

    expect(
      routeAfterIntent(makeState({ planMode: false, intent: "CHAT" })),
    ).toBe("chatAgent");

    expect(
      shouldContinue(
        makeState({
          planMode: false,
          implementationPlan: { content: "x", status: "approved" },
          messages: [new AIMessage("Done!")],
        }),
      ),
    ).toBe("__end__");
  });

  it("preserves Specs -> Design workflow when planMode is true", () => {
    expect(
      routeAfterIntent(makeState({ planMode: true, intent: "CREATE_SYSTEM" })),
    ).toBe("requirementsAgent");
  });
});
