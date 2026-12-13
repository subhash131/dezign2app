import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { SPECIALIST_AGENT_KINDS } from "@workspace/types";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import { createAgentNodes, createRequirementsAndPlanNodes } from "../agent/nodes";
import {
  MAX_ARCHITECT_DISPATCHES,
  SPECIALIST_CONFIGS,
} from "../agent/nodes/specialists";
import {
  formatNodeSchemaContextForSpecialist,
  validateNodePatchAgainstSchema,
} from "../tools";
import { formatCanvasState } from "../utils";
import {
  afterTools,
  routeAfterArchitect,
  routeAfterIntent,
  routeAfterMiniClarify,
  routeAfterVerify,
  shouldContinueSpecialist,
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
    activeSpecialistTask: null,
    architectAction: "idle",
    architectDispatchCount: 0,
    completedSpecialistSteps: [],
    specialistQueue: [],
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

describe("Closed-loop normal-mode workflow: Clarify -> Mini-Design -> Approve -> Architect <-> Specialists -> Critic Verify -> Summarize", () => {
  it("invokes Architect after each specialist until Architect requests Critic feedback, and retries via Architect when Critic fails", async () => {
    let clarifyCalls = 0;
    let architectCalls = 0;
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
                questions: [
                  "Which room ID should messages be scoped to?",
                  "Should auth be required?",
                ],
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
        if (sys.includes("Canvas Architect")) {
          architectCalls += 1;
          if (architectCalls === 1) {
            return new AIMessage(
              JSON.stringify({
                action: "dispatch",
                task: {
                  specialist: "websocket",
                  instruction: "Configure WebSocketNode chat.send and listeners",
                },
                rationale: "Configure WebSocket node first",
              }),
            );
          }
          if (architectCalls === 2) {
            return new AIMessage(
              JSON.stringify({
                action: "dispatch",
                task: {
                  specialist: "webPage",
                  instruction: "Add sendMessage action on /chat page",
                },
                rationale: "Next add WebPage trigger",
              }),
            );
          }
          if (architectCalls === 3) {
            return new AIMessage(
              JSON.stringify({
                action: "dispatch",
                task: {
                  specialist: "edgeWiring",
                  instruction: "Wire WebPage sendMessage -> WebSocket handles",
                },
                rationale: "Wire nodes cleanly",
              }),
            );
          }
          if (architectCalls === 4) {
            return new AIMessage(
              JSON.stringify({
                action: "verify",
                rationale: "All nodes and edges applied; ready for critic validation.",
              }),
            );
          }
          if (architectCalls === 5) {
            expect(sys).toContain("CRITIC FEEDBACK FROM VERIFICATION");
            expect(sys).toContain("roomId payload field is missing on chat.send");
            return new AIMessage(
              JSON.stringify({
                action: "dispatch",
                task: {
                  specialist: "websocket",
                  instruction: "Add roomId field to chat.send emitter/listener",
                },
              }),
            );
          }
          return new AIMessage(
            JSON.stringify({
              action: "verify",
              rationale: "Fix applied; ask Critic to re-validate.",
            }),
          );
        }
        if (sys.includes("Implementation Summarizer")) {
          return new AIMessage(
            "Implemented and verified chat.send WebSocket flow with roomId.",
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
            summary:
              "Verified WebSocket send action and roomId against approved mini-design.",
          }),
        );
      },
      bindTools: () => ({
        invoke: async () => new AIMessage("Completed assigned node task."),
      }),
    });

    const {
      intentIdentifier,
      architectOrchestrator,
      websocketAgent,
      webPageAgent,
      edgeWiringAgent,
      summarizeAgent,
      verifyAgent,
    } = createAgentNodes(stubLlm);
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

    // Turn 3: User approves -> approveMiniDesign -> closed-loop Architect <-> Specialists
    state = {
      ...state,
      messages: [...state.messages, new HumanMessage("approve")],
    };
    state = { ...state, ...(await intentIdentifier(state, {})) };
    expect(state.planDecision).toBe("approve");
    expect(routeAfterIntent(state)).toBe("approveMiniDesign");

    state = { ...state, ...(await approveMiniDesign(state)) };
    expect(state.implementationPlan.status).toBe("approved");

    // Iteration 1: Architect -> websocketAgent -> returns to Architect
    state = { ...state, ...(await architectOrchestrator(state, {})) };
    expect(state.architectAction).toBe("dispatch");
    expect(state.architectDispatchCount).toBe(1);
    expect(routeAfterArchitect(state)).toBe("websocketAgent");
    expect(afterTools({ ...state, activeBuilder: "websocketAgent" })).toBe(
      "websocketAgent",
    );

    const wsRes = await websocketAgent(state, {});
    state = { ...state, ...wsRes, messages: [...state.messages, ...wsRes.messages] };
    expect(state.completedSpecialistSteps.map((s) => s.specialist)).toEqual([
      "websocket",
    ]);
    expect(shouldContinueSpecialist(state)).toBe("architectOrchestrator");

    // Iteration 2: Architect sees websocket finished -> dispatches webPageAgent -> returns to Architect
    state = { ...state, ...(await architectOrchestrator(state, {})) };
    expect(routeAfterArchitect(state)).toBe("webPageAgent");
    const wpRes = await webPageAgent(state, {});
    state = { ...state, ...wpRes, messages: [...state.messages, ...wpRes.messages] };
    expect(shouldContinueSpecialist(state)).toBe("architectOrchestrator");

    // Iteration 3: Architect dispatches edgeWiringAgent -> returns to Architect
    state = { ...state, ...(await architectOrchestrator(state, {})) };
    expect(routeAfterArchitect(state)).toBe("edgeWiringAgent");
    const ewRes = await edgeWiringAgent(state, {});
    state = { ...state, ...ewRes, messages: [...state.messages, ...ewRes.messages] };
    expect(state.completedSpecialistSteps.map((s) => s.specialist)).toEqual([
      "websocket",
      "webPage",
      "edgeWiring",
    ]);
    expect(shouldContinueSpecialist(state)).toBe("architectOrchestrator");

    // Iteration 4: Architect decides to ask Critic for feedback ("verify")
    state = { ...state, ...(await architectOrchestrator(state, {})) };
    expect(state.architectAction).toBe("verify");
    expect(state.architectDispatchCount).toBe(0);
    expect(routeAfterArchitect(state)).toBe("verifyAgent");

    // Simulate executed tools + Critic rejection -> loops back to Architect
    state = {
      ...state,
      messages: [
        ...state.messages,
        new ToolMessage({
          name: "upsert_websocket",
          tool_call_id: "c1",
          content: JSON.stringify({ ok: true }),
        }),
        new AIMessage("Implemented initial flow."),
      ],
      toolCallCount: 1,
    };
    const verify1 = await verifyAgent(state, {});
    state = { ...state, ...verify1 };
    expect(state.verificationResult.passed).toBe(false);
    expect(state.verificationResult.canRetry).toBe(true);
    expect(routeAfterVerify(state)).toBe("architectOrchestrator");

    // Retry Iteration: Architect receives Critic feedback -> dispatches websocketAgent -> returns -> chooses "verify"
    state = { ...state, ...(await architectOrchestrator(state, {})) };
    expect(routeAfterArchitect(state)).toBe("websocketAgent");
    const wsFixRes = await websocketAgent(state, {});
    state = {
      ...state,
      ...wsFixRes,
      messages: [
        ...state.messages,
        ...wsFixRes.messages,
        new ToolMessage({
          name: "upsert_websocket",
          tool_call_id: "c2",
          content: JSON.stringify({ ok: true }),
        }),
        new AIMessage("Added roomId."),
      ],
      toolCallCount: 2,
    };
    expect(shouldContinueSpecialist(state)).toBe("architectOrchestrator");

    state = { ...state, ...(await architectOrchestrator(state, {})) };
    expect(state.architectAction).toBe("verify");
    expect(routeAfterArchitect(state)).toBe("verifyAgent");

    const verify2 = await verifyAgent(state, {});
    state = { ...state, ...verify2 };
    expect(state.verificationResult.passed).toBe(true);
    expect(state.implementationPlan.status).toBe("edges_built");
    expect(routeAfterVerify(state)).toBe("summarizeAgent");

    const summaryRes = await summarizeAgent(state, {});
    expect(String(summaryRes.messages[0]?.content ?? "").length).toBeGreaterThan(0);

    // Turn 4: Next request in same session replaces active slots and rolls Request 1 into priorPhasesContext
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
    expect(nextIntent.implementationPlan?.status).toBe("none");
    expect(nextIntent.architectDispatchCount).toBe(0);
    expect(nextIntent.completedSpecialistSteps).toEqual([]);
    expect(routeAfterIntent({ ...state, ...nextIntent })).toBe("miniClarifyAgent");
  });

  it("registers a dedicated specialist node and afterTools loop-back for every node family and bounds max Architect dispatches", async () => {
    const noopLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("{}"),
      bindTools: () => ({ invoke: async () => new AIMessage("done") }),
    });
    const nodes = createAgentNodes(noopLlm) as Record<string, unknown>;

    for (const kind of SPECIALIST_AGENT_KINDS) {
      const cfg = SPECIALIST_CONFIGS[kind];
      expect(typeof nodes[cfg.nodeName]).toBe("function");
      expect(
        routeAfterArchitect(
          makeBaseState({
            architectAction: "dispatch",
            activeSpecialistTask: { specialist: kind, instruction: "configure" },
          }),
        ),
      ).toBe(cfg.nodeName);
      expect(
        afterTools(makeBaseState({ activeBuilder: cfg.nodeName })),
      ).toBe(cfg.nodeName);
    }

    const { architectOrchestrator } = createAgentNodes(noopLlm);
    const bounded = await architectOrchestrator(
      makeBaseState({
        architectDispatchCount: MAX_ARCHITECT_DISPATCHES,
      }),
      {},
    );
    expect(bounded.architectAction).toBe("verify");
    expect(bounded.architectDispatchCount).toBe(0);
    expect(routeAfterArchitect(makeBaseState(bounded))).toBe("verifyAgent");
  });

  it("injects per-node Zod/Convex schema contracts into specialist prompts, pre-validates patch_node_data, and formats websocket/sqs summaries", async () => {
    for (const kind of SPECIALIST_AGENT_KINDS) {
      const schemaText = formatNodeSchemaContextForSpecialist(kind);
      if (kind === "edgeWiring") {
        expect(schemaText).toBe("");
      } else {
        expect(schemaText.length).toBeGreaterThan(20);
      }
    }

    expect(formatNodeSchemaContextForSpecialist("websocket")).toContain("serverConfig");
    expect(formatNodeSchemaContextForSpecialist("messaging")).toContain("sqs");

    let capturedWebsocketPrompt = "";
    const captureLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("{}"),
      bindTools: () => ({
        invoke: async (msgs: Array<{ content?: unknown }>) => {
          capturedWebsocketPrompt = String(msgs?.[0]?.content ?? "");
          return new AIMessage("done");
        },
      }),
    });
    const { websocketAgent } = createAgentNodes(captureLlm);
    await websocketAgent(
      makeBaseState({
        activeSpecialistTask: { specialist: "websocket", instruction: "Inspect ws" },
      }),
      {},
    );
    expect(capturedWebsocketPrompt).toContain("OWNED NODE DATA SCHEMAS");
    expect(capturedWebsocketPrompt).toContain("`websocket`:");

    const badSqsKey = validateNodePatchAgainstSchema(
      "sqs",
      { label: "Jobs", bogusField: 123 },
      ["bogusField"],
    );
    expect(badSqsKey.ok).toBe(false);
    expect(badSqsKey.message).toContain("bogusField");

    const badSqsType = validateNodePatchAgainstSchema(
      "sqs",
      { label: "Jobs", sqsBroker: { fifo: "yes" } },
      ["sqsBroker"],
    );
    expect(badSqsType.ok).toBe(false);

    const goodSqsPatch = validateNodePatchAgainstSchema(
      "sqs",
      { sqsBroker: { fifo: true, visibilityTimeout: 30 }, failureHandling: "dlq" },
      ["sqsBroker", "failureHandling"],
    );
    expect(goodSqsPatch.ok).toBe(true);

    const formatted = formatCanvasState({
      nodes: [
        {
          id: "ws_1",
          nodeId: "ws_1",
          type: "websocket",
          data: {
            label: "Realtime WS",
            attachMode: "attach",
            hostServiceNodeId: "svc_1",
            serverConfig: { enabled: true, path: "/ws" },
            clientConfig: { enabled: true },
            clientEmitters: [{ id: "wsce_1", name: "chat.send", action: "emit", rooms: ["roomId"] }],
          },
        },
        {
          id: "sqs_1",
          nodeId: "sqs_1",
          type: "sqs",
          data: {
            label: "Email Queue",
            sqsBroker: { fifo: true },
            failureHandling: "dlq",
            queues: [{ id: "q_1", name: "emails.fifo" }],
          },
        },
      ],
      edges: [],
      endpoints: [],
      events: [],
    });
    expect(formatted).toContain("[WebSocketNode]");
    expect(formatted).toContain("ws-client-emit-in-wsce_1");
    expect(formatted).toContain("[Messaging:sqs]");
    expect(formatted).toContain("fifo=true");
    expect(formatted).toContain("failureHandling=dlq");
  });
});
