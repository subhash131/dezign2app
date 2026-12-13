import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import { createAgentNodes, createRequirementsAndPlanNodes } from "../agent/nodes";
import {
  routeAfterIntent,
  routeAfterMiniClarify,
  routeAfterVerify,
  shouldContinue,
} from "../agent/router";

function makeBaseState(
  overrides: Partial<typeof GraphAnnotation.State> = {},
): typeof GraphAnnotation.State {
  const base: typeof GraphAnnotation.State = {
    messages: [],
    projectId: "",
    convexUrl: "",
    token: "",
    viewportCenter: { x: 0, y: 0 },
    canvasStateContext: "",
    requirements: DEFAULT_REQUIREMENTS,
    implementationPlan: DEFAULT_PLAN,
    phase: 1,
    priorPhasesContext: "",
    intent: "EDIT_SYSTEM",
    planDecision: "not_applicable",
    planMode: false,
    directCanvasEdit: false,
    askBeforeSpecOrPlanEdit: false,
    readyForRequirementsSync: false,
    referencedEntities: [],
    activeBuilder: "canvasAgent",
    frontendToolTurns: 0,
    backendToolTurns: 0,
    clientStateToolTurns: 0,
    verifyRetries: 0,
    lastVerifyToolCallCount: 0,
    toolCallCount: 0,
    verificationResult: {
      passed: false,
      canRetry: false,
      missingItems: [],
      auditWarnings: [],
      summary: "",
    },
  };
  for (const [k, v] of Object.entries(overrides)) {
    if (v !== undefined) {
      (base as Record<string, unknown>)[k] = v;
    }
  }
  return base;
}

describe("Unified normal-mode workflow: Clarify -> Mini-Design -> Approve -> Implement -> Verify", () => {
  it("routes normal-mode requests through Clarify -> Mini-Design -> Approve -> Implement -> Verify loop", async () => {
    let clarifyCalls = 0;
    let verifyCalls = 0;
    const stubLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        const sys = String(msgs?.[0]?.content ?? "");
        if (sys.includes("purely a question/discussion")) {
          return new AIMessage(JSON.stringify({ intent: "EDIT_SYSTEM" }));
        }
        if (sys.includes("Requirements Clarifier")) {
          clarifyCalls += 1;
          if (clarifyCalls === 1) {
            return new AIMessage(
              JSON.stringify({
                needsClarification: true,
                questions: ["Which room ID should messages be scoped to?", "Should auth be required?"],
                functional: ["Send WebSocket message from /chat page"],
                nonFunctional: [],
                assumptions: [],
              }),
            );
          }
          return new AIMessage(
            JSON.stringify({
              needsClarification: false,
              questions: [],
              functional: ["Send WebSocket message chat.send scoped to roomId"],
              nonFunctional: ["Require authenticated session"],
              assumptions: ["WebSocket connection enabled on /chat"],
            }),
          );
        }
        if (sys.includes("You are proposing a concise **Mini-Design**")) {
          return new AIMessage(
            "### Mini-Design\n1. Mental Model: client emit chat.send -> server listen -> server emit chat.message -> client listen.\n2. Maintain roomId.\nReply **approve** to implement this design.",
          );
        }
        verifyCalls += 1;
        if (verifyCalls === 1) {
          return new AIMessage(
            JSON.stringify({
              passed: false,
              missingItems: ["roomId payload field is missing on chat.send"],
              summary: "Missing roomId.",
            }),
          );
        }
        return new AIMessage(
          JSON.stringify({
            passed: true,
            missingItems: [],
            summary: "Verified WebSocket send action and roomId against approved mini-design.",
          }),
        );
      },
      bindTools: () => ({ invoke: async () => new AIMessage("ok") }),
    });

    const { intentIdentifier, verifyAgent } = createAgentNodes(stubLlm);
    const { miniClarifyAgent, miniDesignAgent, approveMiniDesign } =
      createRequirementsAndPlanNodes(stubLlm);

    // Turn 1: User request -> intentIdentifier -> miniClarifyAgent asks questions -> __end__
    let state = makeBaseState({
      messages: [new HumanMessage("add an action on the web page to send message")],
    });
    state = { ...state, ...(await intentIdentifier(state, {})) };
    expect(state.directCanvasEdit).toBe(false);
    expect(routeAfterIntent(state)).toBe("miniClarifyAgent");

    const clarifyRes1 = await miniClarifyAgent(state, {});
    state = { ...state, ...clarifyRes1 };
    expect(state.requirements.status).toBe("pending");
    expect(routeAfterMiniClarify(state)).toBe("__end__");

    // Turn 2: User clarifies -> miniClarifyAgent confirms -> miniDesignAgent proposes plan -> __end__
    state = {
      ...state,
      messages: [
        ...state.messages,
        new HumanMessage("Scope to roomId and require auth"),
      ],
    };
    state = { ...state, ...(await intentIdentifier(state, {})) };
    expect(routeAfterIntent(state)).toBe("miniClarifyAgent");

    const clarifyRes2 = await miniClarifyAgent(state, {});
    state = { ...state, ...clarifyRes2 };
    expect(state.requirements.status).toBe("confirmed");
    expect(routeAfterMiniClarify(state)).toBe("miniDesignAgent");

    const designRes = await miniDesignAgent(state, {});
    state = { ...state, ...designRes };
    expect(state.implementationPlan.status).toBe("proposed");

    // Turn 3: User approves -> approveMiniDesign -> canvasAgent -> verifyAgent
    state = {
      ...state,
      messages: [...state.messages, new HumanMessage("approve")],
    };
    state = { ...state, ...(await intentIdentifier(state, {})) };
    expect(state.planDecision).toBe("approve");
    expect(routeAfterIntent(state)).toBe("approveMiniDesign");

    state = { ...state, ...(await approveMiniDesign(state)) };
    expect(state.implementationPlan.status).toBe("approved");

    // Simulate canvasAgent completing implementation -> shouldContinue routes to verifyAgent
    state = {
      ...state,
      messages: [
        ...state.messages,
        new ToolMessage({
          name: "upsert_websocket",
          tool_call_id: "c1",
          content: JSON.stringify({ ok: true }),
        }),
        new AIMessage("Implemented WebSocket send action."),
      ],
      toolCallCount: 1,
    };
    expect(shouldContinue(state)).toBe("verifyAgent");

    // First verify fails -> routes back to implementation step (canvasAgent)
    const verify1 = await verifyAgent(state, {});
    state = { ...state, ...verify1 };
    expect(state.verificationResult.passed).toBe(false);
    expect(state.verificationResult.canRetry).toBe(true);
    expect(routeAfterVerify(state)).toBe("canvasAgent");

    // Repair succeeds -> second verify passes -> marks edges_built and exits to __end__
    state = {
      ...state,
      messages: [
        ...state.messages,
        new ToolMessage({
          name: "upsert_websocket",
          tool_call_id: "c2",
          content: JSON.stringify({ ok: true }),
        }),
        new AIMessage("Added roomId."),
      ],
      toolCallCount: 2,
    };
    const verify2 = await verifyAgent(state, {});
    state = { ...state, ...verify2 };
    expect(state.verificationResult.passed).toBe(true);
    expect(state.implementationPlan.status).toBe("edges_built");
    expect(routeAfterVerify(state)).toBe("__end__");

    // Turn 4: Next request in the same session replaces active slots and rolls Request 1 into priorPhasesContext
    state = {
      ...state,
      messages: [
        ...state.messages,
        new HumanMessage("now add a button on /chat to leave the room"),
      ],
    };
    const nextIntent = await intentIdentifier(state, {});
    expect(nextIntent.phase).toBe(2);
    expect(nextIntent.priorPhasesContext).toContain("Request/Phase 1:");
    expect(nextIntent.requirements?.status).toBe("pending");
    expect(nextIntent.requirements?.functional).toEqual([]);
    expect(nextIntent.implementationPlan?.status).toBe("none");
    expect(nextIntent.implementationPlan?.content).toBe("");
    expect(routeAfterIntent({ ...state, ...nextIntent })).toBe("miniClarifyAgent");
  });
});
