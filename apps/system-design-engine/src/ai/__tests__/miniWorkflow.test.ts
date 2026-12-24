import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { SPECIALIST_AGENT_KINDS } from "@workspace/types";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import {
  compressPriorPhasesContext,
  createAgentNodes,
  createRequirementsAndPlanNodes,
  FALLBACK_TEXT_NODES,
  filterUnsupportedClarificationQuestions,
  MAX_PRIOR_CONTEXT_CHARS,
  rollCompletedRequestIntoPriorContext,
} from "../agent/nodes";
import {
  MAX_ARCHITECT_DISPATCHES,
  SPECIALIST_CONFIGS,
} from "../agent/nodes/specialists";
import {
  ensureFeatureRoadmapInPlan,
  getActiveFeatureProgress,
  markFeatureCompletedInPlan,
  parseFeatureRoadmap,
} from "../agent/featureSlices";
import {
  formatNodeSchemaContextForSpecialist,
  validateNodePatchAgainstSchema,
} from "../tools";
import {
  invokeStructuredOutputLLM,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
} from "../agent/utils";
import { formatCanvasState } from "../utils";
import {
  afterTools,
  routeAfterArchitect,
  routeAfterIntent,
  routeAfterMiniClarify,
  routeAfterVerify,
  shouldContinueSpecialist,
} from "../agent/router";
import {
  EmptyModelResponseError,
  inferPendingDesignFromMessages,
  runGraphPassWithRetry,
} from "../../routes/canvas-ai";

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
    canvasSnapshot: null,
    canvasRevision: undefined,
    webPageSliceCache: {},
    requirements: DEFAULT_REQUIREMENTS,
    implementationPlan: DEFAULT_PLAN,
    phase: 1,
    priorPhasesContext: "",
    intent: "EDIT_SYSTEM",
    planDecision: "not_applicable",
    directCanvasEdit: false,
    directEditDomains: [],
    directEditPlan: [],
    referencedEntities: [],
    activeBuilder: "canvasAgent",
    activeSpecialistTask: null,
    architectAction: "idle",
    architectDispatchCount: 0,
    completedSpecialistSteps: [],
    specialistQueue: [],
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
        if (sys.includes("Classify the user's latest message into one route")) {
          const isProposed = sys.includes('implementationPlan.status: "proposed"');
          const isApprove = isProposed && /HUMAN:\s*approve/i.test(sys);
          const isRevise = isProposed && !isApprove;
          return new AIMessage(
            JSON.stringify({
              route: isApprove
                ? "APPROVE_PLAN"
                : isRevise
                  ? "REVISE_PLAN"
                  : "MINI_DESIGN",
            }),
          );
        }
        if (sys.includes("Requirements Analyzer")) {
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
        if (sys.includes("System Architecture Verification Agent")) {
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
        }
        return new AIMessage("{}");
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

    // Turn 1: User request -> intentIdentifier -> miniClarifyAgent infers defaults & confirms -> miniDesignAgent proposes plan -> __end__
    let state = makeBaseState({
      messages: [new HumanMessage("add an action on the web page to send message")],
    });
    state = { ...state, ...(await intentIdentifier(state, {})) };
    expect(state.directCanvasEdit).toBe(false);
    expect(routeAfterIntent(state)).toBe("miniClarifyAgent");

    const clarifyRes1 = await miniClarifyAgent(state, {});
    state = { ...state, ...clarifyRes1 };
    expect(state.requirements.status).toBe("confirmed");
    expect(routeAfterMiniClarify(state)).toBe("miniDesignAgent");

    const designRes = await miniDesignAgent(state, {});
    state = { ...state, ...designRes };
    expect(state.implementationPlan.status).toBe("proposed");

    // Turn 2: User suggests changes -> REVISE_PLAN -> miniDesignAgent re-drafts updated plan -> __end__
    state = {
      ...state,
      messages: [
        ...state.messages,
        ...designRes.messages,
        new HumanMessage("Scope to roomId and require auth"),
      ],
    };
    state = { ...state, ...(await intentIdentifier(state, {})) };
    expect(state.planDecision).toBe("revise");
    expect(routeAfterIntent(state)).toBe("miniDesignAgent");

    const revisedDesignRes = await miniDesignAgent(state, {});
    state = { ...state, ...revisedDesignRes };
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
    expect(formatNodeSchemaContextForSpecialist("websocket")).not.toContain("rtcServerConfig");
    expect(formatNodeSchemaContextForSpecialist("webrtc")).toContain("rtcServerConfig");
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

  it("uses native withStructuredOutput on capable models and falls back gracefully if provider rejects jsonSchema", async () => {
    let usedNative = false;
    const schema = z.object({ action: z.enum(["dispatch", "verify"]), note: z.string() });
    const nativeLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("should not bypass withStructuredOutput"),
      withStructuredOutput: () => ({
        invoke: async () => {
          usedNative = true;
          return {
            raw: new AIMessage('{"action":"verify","note":"ok"}'),
            parsed: { action: "verify", note: "ok" },
          };
        },
      }),
    });
    const res = await invokeStructuredOutputLLM(nativeLlm, schema, [], {}, { name: "test_schema" });
    expect(usedNative).toBe(true);
    expect(res.parsed).toEqual({ action: "verify", note: "ok" });

    let calledFallbackMethod = "";
    const fallbackLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage('{"action":"dispatch","note":"recovered"}'),
      withStructuredOutput: (_s: unknown, cfg: { method?: string }) => ({
        invoke: async () => {
          calledFallbackMethod = cfg?.method || "";
          if (cfg?.method === "jsonSchema") {
            throw new Error("json_schema response_format not supported by provider");
          }
          return {
            raw: new AIMessage('{"action":"dispatch","note":"tool"}'),
            parsed: { action: "dispatch", note: "tool" },
          };
        },
      }),
    });
    const fallbackRes = await invokeStructuredOutputLLM(
      fallbackLlm,
      schema,
      [],
      {},
      { name: "test_schema" },
    );
    expect(calledFallbackMethod).toBe("functionCalling");
    expect(fallbackRes.parsed).toEqual({ action: "dispatch", note: "tool" });
  });

  it("compresses oversized priorPhasesContext via LLM without mid-string slicing and falls back on line boundaries", async () => {
    // 1. Fast path: below threshold does not call LLM
    let llmCalls = 0;
    const countingLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        llmCalls += 1;
        return new AIMessage("Compressed baseline");
      },
    });
    const shortPrior = "Request/Phase 1: Build /chat page with WebSocket chat.send";
    expect(
      await compressPriorPhasesContext(shortPrior, { llm: countingLlm }),
    ).toBe(shortPrior);
    expect(llmCalls).toBe(0);

    // 2. Over threshold: invokes LLM compression and strips code fences
    const longPhases = [
      `Request/Phase 1: ${"Auth login and JWT session middleware. ".repeat(25)}`,
      `Request/Phase 2: ${"Orders API POST /orders and Postgres orders table. ".repeat(25)}`,
      `Request/Phase 3: WebSocket /ws chat.send -> roomId broadcast`,
    ].join("\n");
    expect(longPhases.length).toBeGreaterThan(MAX_PRIOR_CONTEXT_CHARS);

    const compressed = await compressPriorPhasesContext(longPhases, {
      llm: z.custom<SupportedChatModel>().parse({
        invoke: async () => {
          llmCalls += 1;
          return new AIMessage(
            "```\nBaseline: Auth JWT middleware; POST /orders -> orders table; WebSocket /ws chat.send (roomId).\n```",
          );
        },
      }),
    });
    expect(llmCalls).toBe(1);
    expect(compressed).toBe(
      "Baseline: Auth JWT middleware; POST /orders -> orders table; WebSocket /ws chat.send (roomId).",
    );

    // 3. Fallback when LLM throws: drops oldest whole lines cleanly without mid-word cuts
    const failingLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        throw new Error("rate limit");
      },
    });
    const fallback = await compressPriorPhasesContext(longPhases, {
      llm: failingLlm,
    });
    expect(fallback.length).toBeLessThanOrEqual(MAX_PRIOR_CONTEXT_CHARS);
    expect(fallback).toContain("Request/Phase 3: WebSocket /ws chat.send -> roomId broadcast");
    expect(fallback.startsWith("Request/Phase ")).toBe(true);

    // 4. rollCompletedRequestIntoPriorContext compresses via LLM when combined exceeds threshold
    const rolled = await rollCompletedRequestIntoPriorContext(
      {
        phase: 3,
        priorPhasesContext: longPhases,
        requirements: {
          functional: ["Add /billing checkout endpoint"],
          nonFunctional: ["Idempotent Stripe webhook"],
          assumptions: [],
          status: "confirmed",
        },
        implementationPlan: {
          content: "POST /billing/checkout -> StripeService",
          status: "edges_built",
        },
      },
      { llm: countingLlm },
    );
    expect(rolled.phase).toBe(4);
    expect(rolled.priorPhasesContext).toBe("Compressed baseline");
    expect(rolled.requirements?.status).toBe("pending");
    expect(rolled.implementationPlan?.status).toBe("none");
  });

  it("injects fixed platform/stack capabilities into clarifier/designer prompts and strips unsupported mobile or tech-stack clarification questions", async () => {
    expect(
      filterUnsupportedClarificationQuestions([
        "Which platform(s) should this target — web only, or also mobile (iOS/Android)?",
        "Should this be a single-tenant app (one workspace) or multi-tenant (multiple workspaces/teams like Slack)?",
        "Do you need voice/video calls, or just text messaging + file sharing?",
        "Any specific tech stack preference (e.g., React, Next.js, Node, Python, Firebase)?",
        "Which database should we use (PostgreSQL, MongoDB, or MySQL)?",
        "Do you want a plain React SPA or Next.js for the frontend?",
        "Should messages be persisted in the database and delivered over WebSockets?",
      ]),
    ).toEqual([
      "Should this be a single-tenant app (one workspace) or multi-tenant (multiple workspaces/teams like Slack)?",
      "Do you need voice/video calls, or just text messaging + file sharing?",
      "Should messages be persisted in the database and delivered over WebSockets?",
    ]);

    const capturedPrompts: string[] = [];
    const slackLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        const sys = String(msgs?.[0]?.content ?? "");
        capturedPrompts.push(sys);
        if (sys.includes("Requirements Analyzer")) {
          return new AIMessage(
            JSON.stringify({
              needsClarification: true,
              questions: [
                "Which platform(s) should this target — web only, or also mobile (iOS/Android)?",
                "Should this be a single-tenant app (one workspace) or multi-tenant (multiple workspaces/teams like Slack)?",
                "Do you need voice/video calls, or just text messaging + file sharing?",
                "Any specific tech stack preference (e.g., React, Next.js, Node, Python, Firebase)?",
              ],
              functional: ["Real-time Slack-like workspace messaging"],
              nonFunctional: [],
              assumptions: ["Next.js (TypeScript) web app with TypeScript backend and PostgreSQL"],
            }),
          );
        }
        return new AIMessage("### Design: Slack App\nReply **approve** to implement this design.");
      },
    });

    const { miniClarifyAgent, miniDesignAgent } = createRequirementsAndPlanNodes(slackLlm);
    const clarifyRes = await miniClarifyAgent(
      makeBaseState({ messages: [new HumanMessage("help me create a slack like app")] }),
      {},
    );

    expect(capturedPrompts[0]).toContain("SUPPORTED PLATFORM & TECH STACK");
    expect(capturedPrompts[0]).toContain("Web application ONLY");
    expect(capturedPrompts[0]).toContain("TypeScript ONLY");
    expect(capturedPrompts[0]).toContain("Next.js ONLY");
    expect(capturedPrompts[0]).toContain("PostgreSQL ONLY");
    expect(clarifyRes.requirements?.status).toBe("confirmed");

    const joinedAssumptions = (clarifyRes.requirements?.assumptions ?? []).join("\n");
    expect(joinedAssumptions).toContain("single-tenant");
    expect(joinedAssumptions).toContain("voice/video calls");
    expect(joinedAssumptions).not.toMatch(/mobile|iOS|Android|tech stack|React,|Python|Firebase/i);

    // When all generated questions are unsupported platform/stack questions, proceed directly to confirmed without adding question assumptions
    const allUnsupportedLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        const sys = String(msgs?.[0]?.content ?? "");
        capturedPrompts.push(sys);
        if (sys.includes("Requirements Analyzer")) {
          return new AIMessage(
            JSON.stringify({
              needsClarification: true,
              questions: [
                "Which platform(s) should this target — web only, or also mobile (iOS/Android)?",
                "Any specific tech stack preference (e.g., React, Next.js, Node, Python, Firebase)?",
              ],
              functional: ["Real-time Slack-like workspace messaging"],
              nonFunctional: [],
              assumptions: ["Next.js (TypeScript) web app with TypeScript backend and PostgreSQL"],
            }),
          );
        }
        return new AIMessage("### Design: Slack App\nReply **approve** to implement this design.");
      },
    });

    const nodes2 = createRequirementsAndPlanNodes(allUnsupportedLlm);
    const autoConfirmed = await nodes2.miniClarifyAgent(
      makeBaseState({ messages: [new HumanMessage("help me create a slack like app")] }),
      {},
    );
    expect(autoConfirmed.requirements?.status).toBe("confirmed");
    expect(autoConfirmed.requirements?.assumptions).toEqual([
      "Next.js (TypeScript) web app with TypeScript backend and PostgreSQL",
    ]);

    await miniDesignAgent(
      makeBaseState({
        messages: [new HumanMessage("use defaults")],
        requirements: autoConfirmed.requirements,
      }),
      {},
    );
    expect(capturedPrompts[capturedPrompts.length - 1]).toContain(
      "SUPPORTED PLATFORM & TECH STACK",
    );
  });

  it("retries transient 'terminated' / socket errors across structured, text, and tool LLM invocations", async () => {
    let structuredAttempts = 0;
    const schema = z.object({ route: z.literal("MINI_DESIGN") });
    const flakyStructuredLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage('{"route":"MINI_DESIGN"}'),
      withStructuredOutput: () => ({
        invoke: async () => {
          structuredAttempts += 1;
          if (structuredAttempts === 1) {
            throw new TypeError("terminated", {
              cause: new Error("other side closed"),
            });
          }
          return {
            raw: new AIMessage('{"route":"MINI_DESIGN"}'),
            parsed: { route: "MINI_DESIGN" },
          };
        },
      }),
    });
    const structuredRes = await invokeStructuredOutputLLM(
      flakyStructuredLlm,
      schema,
      [],
      {},
      { name: "intent_classifier" },
    );
    expect(structuredAttempts).toBe(2);
    expect(structuredRes.parsed).toEqual({ route: "MINI_DESIGN" });

    let textAttempts = 0;
    const flakyTextLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        textAttempts += 1;
        if (textAttempts === 1) {
          throw new TypeError("terminated");
        }
        return new AIMessage("Recovered text response");
      },
    });
    const textRes = await invokeTextOnlyLLM(flakyTextLlm, [
      new HumanMessage("hi"),
    ]);
    expect(textAttempts).toBe(2);
    expect(textRes.content).toBe("Recovered text response");

    let toolAttempts = 0;
    const flakyToolLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("unused"),
      bindTools: () => ({
        invoke: async () => {
          toolAttempts += 1;
          if (toolAttempts === 1) {
            throw new TypeError("terminated");
          }
          return new AIMessage("Recovered tool response");
        },
      }),
    });
    const toolRes = await invokeWithToolsRecovery(
      flakyToolLlm,
      [],
      [new HumanMessage("add node")],
    );
    expect(toolAttempts).toBe(2);
    expect(toolRes.content).toBe("Recovered tool response");
  });

  it("retries miniDesignAgent when the primary model returns empty or think-only text and throws if still empty", async () => {
    let calls = 0;
    const recoveringLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        calls += 1;
        if (calls === 1) {
          return new AIMessage("<think>thinking only</think>");
        }
        return new AIMessage("### Design: Slack Workspace\nReply **approve** to implement this design.");
      },
    });
    const { miniDesignAgent } = createRequirementsAndPlanNodes(recoveringLlm);
    const recovered = await miniDesignAgent(
      makeBaseState({
        messages: [new HumanMessage("help me build a slack like app")],
        requirements: {
          functional: ["Workspace messaging"],
          nonFunctional: [],
          assumptions: [],
          status: "confirmed",
        },
      }),
      {},
    );
    expect(calls).toBe(2);
    expect(recovered.implementationPlan.content).toContain("### Design: Slack Workspace");

    const alwaysEmptyLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("<think>only reasoning</think>"),
    });
    const emptyNodes = createRequirementsAndPlanNodes(alwaysEmptyLlm);
    await expect(
      emptyNodes.miniDesignAgent(
        makeBaseState({
          messages: [new HumanMessage("help me build a slack like app")],
          requirements: {
            functional: ["Workspace messaging"],
            nonFunctional: [],
            assumptions: [],
            status: "confirmed",
          },
        }),
        {},
      ),
    ).rejects.toThrow(/Design Planner returned an empty response/i);

    let silentEmptyCalls = 0;
    const silentEmptyThenValidLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        silentEmptyCalls += 1;
        if (silentEmptyCalls === 1) {
          return new AIMessage("");
        }
        return new AIMessage("Plain text recovery");
      },
    });
    const recoveredPlain = await invokeTextOnlyLLM(silentEmptyThenValidLlm, [
      new HumanMessage("draft design"),
    ]);
    expect(silentEmptyCalls).toBe(2);
    expect(recoveredPlain.content).toBe("Plain text recovery");
  });

  it("routes LLM-classified approvals (including build notes like 'approved, but take care of...') to approveMiniDesign and infers pending design from streamed markdown messages", async () => {
    const capturedIntentPrompts: string[] = [];
    const llmClassifier = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        const sys = String(msgs?.[0]?.content ?? "");
        capturedIntentPrompts.push(sys);
        if (/HUMAN:\s*revise\b|change auth/i.test(sys)) {
          return new AIMessage(JSON.stringify({ route: "REVISE_PLAN" }));
        }
        return new AIMessage(JSON.stringify({ route: "APPROVE_PLAN" }));
      },
      bindTools: () => ({ invoke: async () => new AIMessage("done") }),
    });
    const { intentIdentifier } = createAgentNodes(llmClassifier);
    const { approveMiniDesign } = createRequirementsAndPlanNodes(llmClassifier);

    const approvalNote = "approved, but take care of rate limiting on POST /messages";
    const stateWithNote = makeBaseState({
      messages: [new HumanMessage(approvalNote)],
      implementationPlan: {
        content: "### Design: Slack App\nReply **approve** to implement this design.",
        status: "proposed",
      },
      requirements: {
        functional: ["Slack workspace messaging"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed",
      },
    });
    const res = await intentIdentifier(stateWithNote, {});
    expect(capturedIntentPrompts).toHaveLength(1);
    expect(res.planDecision).toBe("approve");
    expect(routeAfterIntent({ ...stateWithNote, ...res })).toBe("approveMiniDesign");

    const approvedState = await approveMiniDesign({ ...stateWithNote, ...res });
    expect(approvedState.implementationPlan.status).toBe("approved");
    expect(approvedState.implementationPlan.content).toContain(approvalNote);
    expect(approvedState.requirements?.nonFunctional).toContain(approvalNote);

    const reviseState = makeBaseState({
      messages: [new HumanMessage("change auth to magic links first")],
      implementationPlan: stateWithNote.implementationPlan,
      requirements: stateWithNote.requirements,
    });
    const reviseRes = await intentIdentifier(reviseState, {});
    expect(reviseRes.planDecision).toBe("revise");
    expect(routeAfterIntent({ ...reviseState, ...reviseRes })).toBe("miniDesignAgent");

    const streamedDesignMsg = [
      '<!-- AGENT_TRACE:{"steps":[{"id":"s1","agent":"miniDesignAgent","label":"Design Planner","status":"done"}]} -->',
      "### Design: Slack Workspace",
      "#### 1. Design and Flow",
      "Reply **approve** to implement this design, or tell me what to adjust.",
    ].join("\n");

    const inferred = inferPendingDesignFromMessages([
      { role: "user", content: "help me build a slack like app" },
      { role: "assistant", content: streamedDesignMsg },
      { role: "user", content: "proceed" },
    ]);
    expect(inferred).not.toBeNull();
    expect(inferred?.status).toBe("proposed");
    expect(inferred?.content).toContain("### Design: Slack Workspace");

    const afterBuilt = inferPendingDesignFromMessages([
      { role: "assistant", content: streamedDesignMsg },
      { role: "user", content: "proceed" },
      {
        role: "assistant",
        content: "*🔧 Tool used: `upsert_database_and_entity`*Created tables",
      },
      { role: "user", content: "add another page" },
    ]);
    expect(afterBuilt).toBeNull();
  });

  it("fails closed in verifyAgent when an approved build executes 0 mutating tools or verifier returns invalid JSON, and retries silent specialist turns", async () => {
    const { verifyAgent, serviceAgent } = createAgentNodes(
      z.custom<SupportedChatModel>().parse({
        invoke: async () => new AIMessage("not valid json"),
        bindTools: () => ({
          invoke: async () =>
            new AIMessage("ServiceNode creation: [ServiceNode](node:service-<id>)"),
        }),
      }),
    );

    const noOpVerify = await verifyAgent(
      makeBaseState({
        messages: [new HumanMessage("approve")],
        implementationPlan: {
          content: "### Design: Slack App",
          status: "approved",
        },
        directCanvasEdit: false,
      }),
      {},
    );
    expect(noOpVerify.verificationResult.passed).toBe(false);
    expect(noOpVerify.verificationResult.missingItems.join(" ")).toContain(
      "No canvas mutation succeeded",
    );

    const specialistRes = await serviceAgent(
      makeBaseState({
        messages: [new HumanMessage("approve")],
        activeSpecialistTask: {
          specialist: "service",
          instruction: "Create Slack backend service and endpoints",
        },
      }),
      {},
    );
    expect(specialistRes.completedSpecialistSteps?.[0]?.outcomeSummary).toContain(
      "NO TOOLS EXECUTED",
    );
  });

  it("parses, tracks, and advances 1-feature-at-a-time vertical slices across architectOrchestrator, specialists, verifyAgent, and summarizeAgent", async () => {
    const roadmapPlan = [
      "### Design: Slack Workspace",
      "#### 1. Design and Flow",
      "Full Slack architecture.",
      "#### 4. Feature Implementation Roadmap",
      "- [ ] **Feature 1: Auth & Workspace Shell** — BetterAuth login/signup -> WebApp zones -> /login & /register",
      "- [ ] **Feature 2: Send Message** — Auth check -> /chat send button actionSteps -> WebSocket chat.send -> messages table & POST /messages -> db_ref & wiring",
      "- [ ] **Feature 3: Channels** — /channels page -> GET/POST /channels -> channels table & wiring",
    ].join("\n");

    const parsed = parseFeatureRoadmap(roadmapPlan);
    expect(parsed).toHaveLength(3);
    expect(parsed.map((f) => f.title)).toEqual([
      "Auth & Workspace Shell",
      "Send Message",
      "Channels",
    ]);
    expect(getActiveFeatureProgress(roadmapPlan).activeFeature?.title).toBe(
      "Auth & Workspace Shell",
    );
    expect(
      getActiveFeatureProgress(roadmapPlan, "implement feature 2").activeFeature?.title,
    ).toBe("Send Message");

    const afterF1 = markFeatureCompletedInPlan(roadmapPlan, parsed[0]!);
    expect(afterF1).toContain("- [x] **Feature 1: Auth & Workspace Shell**");
    expect(getActiveFeatureProgress(afterF1).activeFeature?.title).toBe("Send Message");
    expect(getActiveFeatureProgress(afterF1).remainingFeatures).toHaveLength(1);

    // ensureFeatureRoadmapInPlan preserves existing roadmap and extracts/falls back when missing
    expect(
      await ensureFeatureRoadmapInPlan({ planContent: roadmapPlan }),
    ).toBe(roadmapPlan);
    const fallbackWrapped = await ensureFeatureRoadmapInPlan({
      planContent: "### Design: Send Message\nEnd-to-end send message.",
    });
    expect(parseFeatureRoadmap(fallbackWrapped)).toHaveLength(1);

    // Verify end-to-end scoping across architectOrchestrator -> specialist -> verifyAgent -> summarizeAgent -> continue
    const capturedPrompts: Record<string, string[]> = {
      architect: [],
      specialist: [],
      verify: [],
      summarize: [],
    };
    const stubLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        const sys = String(msgs?.[0]?.content ?? "");
        if (sys.includes("Classify the user's latest message into one route")) {
          return new AIMessage(JSON.stringify({ route: "MINI_DESIGN" }));
        }
        if (sys.includes("Canvas Architect")) {
          capturedPrompts.architect!.push(sys);
          if (capturedPrompts.architect!.length === 1) {
            return new AIMessage(
              JSON.stringify({
                action: "dispatch",
                task: {
                  specialist: "auth",
                  instruction: "Configure AuthNode for Feature 1 only.",
                },
              }),
            );
          }
          return new AIMessage(
            JSON.stringify({
              action: "verify",
              rationale: "Feature 1 slice ready for verification.",
            }),
          );
        }
        if (sys.includes("System Architecture Verification Agent")) {
          capturedPrompts.verify!.push(sys);
          return new AIMessage(
            JSON.stringify({
              passed: true,
              missingItems: [],
              summary: "Verified current feature end-to-end.",
            }),
          );
        }
        if (sys.includes("Implementation Summarizer")) {
          capturedPrompts.summarize!.push(sys);
          return new AIMessage("Feature slice verified.");
        }
        return new AIMessage("{}");
      },
      bindTools: () => ({
        invoke: async (msgs: Array<{ content?: unknown }>) => {
          capturedPrompts.specialist!.push(String(msgs?.[0]?.content ?? ""));
          return new AIMessage("Completed feature step.");
        },
      }),
    });

    const {
      intentIdentifier,
      architectOrchestrator,
      authAgent,
      verifyAgent,
      summarizeAgent,
    } = createAgentNodes(stubLlm);

    // Turn 1: Feature 1 active
    let state = makeBaseState({
      messages: [new HumanMessage("approve")],
      implementationPlan: { content: roadmapPlan, status: "approved" },
    });
    state = { ...state, ...(await architectOrchestrator(state, {})) };
    const archPrompt1 = capturedPrompts.architect![0] ?? "";
    expect(archPrompt1).toContain("CURRENT ACTIVE FEATURE TO IMPLEMENT END-TO-END (Feature 1 of 3)");
    expect(archPrompt1).toContain("Auth & Workspace Shell");
    expect(archPrompt1).toContain("DEFERRED FEATURES (DO NOT IMPLEMENT YET)");
    expect(archPrompt1).toContain("Feature 2: Send Message");
    expect(archPrompt1).toContain("NEVER jump to other endpoints or other features");

    const authRes = await authAgent(state, {});
    state = { ...state, ...authRes };
    expect(capturedPrompts.specialist![0]).toContain("ACTIVE FEATURE SCOPE");
    expect(capturedPrompts.specialist![0]).toContain("Feature 1: Auth & Workspace Shell");

    // Verify Feature 1 passes -> marks Feature 1 [x], keeps status="approved"
    state = {
      ...state,
      messages: [
        ...state.messages,
        new ToolMessage({
          name: "configure_auth",
          tool_call_id: "tc_auth_1",
          content: JSON.stringify({ ok: true }),
        }),
        new AIMessage("Auth configured."),
      ],
      toolCallCount: 1,
    };
    const v1 = await verifyAgent(state, {});
    state = { ...state, ...v1 };
    expect(capturedPrompts.verify![0]).toContain("SINGLE-FEATURE END-TO-END SCOPE (Feature 1: Auth & Workspace Shell)");
    expect(capturedPrompts.verify![0]).toContain("DO NOT fail verification for unimplemented future features");
    expect(v1.verificationResult.passed).toBe(true);
    expect(v1.implementationPlan?.status).toBe("approved");
    expect(v1.implementationPlan?.content).toContain("- [x] **Feature 1: Auth & Workspace Shell**");

    await summarizeAgent(state, {});
    expect(capturedPrompts.summarize![0]).toContain("Just completed & verified: **Feature 1: Auth & Workspace Shell**");
    expect(capturedPrompts.summarize![0]).toContain("Reply **continue** to implement the next feature (**Feature 2: Send Message**)");

    // Turn 2: User says "continue" -> routes to architectOrchestrator for Feature 2
    state = {
      ...state,
      messages: [...state.messages, new HumanMessage("continue")],
      architectDispatchCount: 0,
      completedSpecialistSteps: [],
    };
    const contIntent = await intentIdentifier(state, {});
    expect(routeAfterIntent({ ...state, ...contIntent })).toBe("architectOrchestrator");

    state = { ...state, ...(await architectOrchestrator(state, {})) };
    const archPrompt2 = capturedPrompts.architect![1] ?? "";
    expect(archPrompt2).toContain("CURRENT ACTIVE FEATURE TO IMPLEMENT END-TO-END (Feature 2 of 3)");
    expect(archPrompt2).toContain("Send Message");

    // Verify Feature 2 -> marks Feature 2 [x], keeps status="approved" (Feature 3 remains)
    state = {
      ...state,
      messages: [
        ...state.messages,
        new ToolMessage({
          name: "upsert_service_endpoint",
          tool_call_id: "tc_ep_2",
          content: JSON.stringify({ ok: true }),
        }),
        new AIMessage("Implemented Feature 2."),
      ],
      toolCallCount: 2,
    };
    const v2 = await verifyAgent(state, {});
    state = { ...state, ...v2 };
    expect(v2.verificationResult.passed).toBe(true);
    expect(v2.implementationPlan?.status).toBe("approved");
    expect(v2.implementationPlan?.content).toContain("- [x] **Feature 2: Send Message**");

    // Verify Feature 3 (final) -> marks Feature 3 [x], advances status="edges_built"
    state = {
      ...state,
      messages: [
        ...state.messages,
        new HumanMessage("continue"),
        new ToolMessage({
          name: "upsert_service_endpoint",
          tool_call_id: "tc_ep_3",
          content: JSON.stringify({ ok: true }),
        }),
        new AIMessage("Implemented Feature 3."),
      ],
      toolCallCount: 3,
    };
    const v3 = await verifyAgent(state, {});
    expect(v3.verificationResult.passed).toBe(true);
    expect(v3.implementationPlan?.status).toBe("edges_built");
    expect(v3.implementationPlan?.content).toContain("- [x] **Feature 3: Channels**");
  });

  it("retries model-unavailable (503/429) and empty tool responses in invokeTextOnlyLLM, invokeWithToolsRecovery, and runGraphPassWithRetry", async () => {
    let textAttempts = 0;
    const unavailableTextLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        textAttempts += 1;
        if (textAttempts === 1) {
          const err = new Error("503 Service Unavailable: model overloaded");
          throw err;
        }
        return new AIMessage("Recovered after 503");
      },
    });
    const textRes = await invokeTextOnlyLLM(unavailableTextLlm, [
      new HumanMessage("hello"),
    ]);
    expect(textAttempts).toBe(2);
    expect(textRes.content).toBe("Recovered after 503");

    let authAttempts = 0;
    const unauthorizedLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        authAttempts += 1;
        throw new Error("401 Unauthorized: invalid_api_key");
      },
    });
    await expect(
      invokeTextOnlyLLM(unauthorizedLlm, [new HumanMessage("hello")]),
    ).rejects.toThrow(/401 Unauthorized/);
    expect(authAttempts).toBe(1);

    let toolEmptyAttempts = 0;
    const emptyThenToolLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("unused"),
      bindTools: () => ({
        invoke: async () => {
          toolEmptyAttempts += 1;
          if (toolEmptyAttempts === 1) {
            return new AIMessage("");
          }
          return new AIMessage({
            content: "",
            tool_calls: [{ id: "tc_1", name: "upsert_service", args: { label: "API" } }],
          });
        },
      }),
    });
    const toolRes = await invokeWithToolsRecovery(
      emptyThenToolLlm,
      [],
      [new HumanMessage("add service")],
    );
    expect(toolEmptyAttempts).toBe(2);
    expect((toolRes as AIMessage).tool_calls).toHaveLength(1);

    let passAttempts = 0;
    const retryMessages: number[] = [];
    const passResult = await runGraphPassWithRetry({
      maxRetries: 2,
      baseDelayMs: 1,
      isDisconnected: () => false,
      onBeforeRetry: (attempt) => {
        retryMessages.push(attempt);
      },
      executePass: async (tracker) => {
        passAttempts += 1;
        if (passAttempts === 1) {
          throw new EmptyModelResponseError();
        }
        tracker.markOutputOrTools();
        return { ok: true };
      },
    });
    expect(passAttempts).toBe(2);
    expect(retryMessages).toEqual([1]);
    expect(passResult).toEqual({ ok: true });

    let midStreamAttempts = 0;
    await expect(
      runGraphPassWithRetry({
        maxRetries: 2,
        baseDelayMs: 1,
        isDisconnected: () => false,
        executePass: async (tracker) => {
          midStreamAttempts += 1;
          tracker.markOutputOrTools();
          throw new Error("503 Service Unavailable");
        },
      }),
    ).rejects.toThrow(/503 Service Unavailable/);
    expect(midStreamAttempts).toBe(1);
  });

  it("caps empty visible response retries at 3 attempts at most with progressive step recovery and keeps canvasAgent in FALLBACK_TEXT_NODES", async () => {
    expect(FALLBACK_TEXT_NODES.has("canvasAgent")).toBe(true);

    // invokeTextOnlyLLM: recovers on attempt 3 (1 initial + 2 retries) with explicit nudge
    let textThreeAttempts = 0;
    const thirdTryTextLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        textThreeAttempts += 1;
        if (textThreeAttempts < 3) {
          return new AIMessage("<think>only reasoning</think>");
        }
        const lastMsgText = String(msgs[msgs.length - 1]?.content ?? "");
        expect(lastMsgText).toMatch(/no visible text/i);
        return new AIMessage("Recovered on attempt 3");
      },
    });
    const thirdTryRes = await invokeTextOnlyLLM(thirdTryTextLlm, [
      new HumanMessage("summarize"),
    ]);
    expect(textThreeAttempts).toBe(3);
    expect(thirdTryRes.content).toBe("Recovered on attempt 3");

    // invokeTextOnlyLLM: stops at 3 attempts total when always empty
    let alwaysEmptyTextCount = 0;
    const alwaysEmptyTextLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        alwaysEmptyTextCount += 1;
        return new AIMessage("");
      },
    });
    const stillEmptyTextRes = await invokeTextOnlyLLM(alwaysEmptyTextLlm, [
      new HumanMessage("summarize"),
    ]);
    expect(alwaysEmptyTextCount).toBe(3);
    expect(stillEmptyTextRes.content).toBe("");

    // invokeTextOnlyLLM: recovers via deliver_response on attempt 3 when retry 1 emits a silent tool call
    let deliverCalls = 0;
    const silentRetryThenDeliverLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => {
        deliverCalls += 1;
        if (deliverCalls === 1) return new AIMessage("");
        return new AIMessage({
          content: "",
          tool_calls: [{ id: "tc_silent", name: "other_tool", args: {} }],
        });
      },
      bindTools: () => ({
        invoke: async () => {
          deliverCalls += 1;
          return new AIMessage({
            content: "",
            tool_calls: [
              {
                id: "tc_deliver",
                name: "deliver_response",
                args: { content: "Delivered on attempt 3" },
              },
            ],
          });
        },
      }),
    });
    const deliveredRes = await invokeTextOnlyLLM(silentRetryThenDeliverLlm, [
      new HumanMessage("reply"),
    ]);
    expect(deliverCalls).toBe(3);
    expect(deliveredRes.content).toBe("Delivered on attempt 3");

    // invokeWithToolsRecovery: recovers on attempt 3 (1 initial + 2 retries) with sequential binding + nudge, and caps at 3 when always empty
    let toolThreeAttempts = 0;
    const bindOptsLog: Array<Record<string, unknown> | undefined> = [];
    const thirdTryToolLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("unused"),
      bindTools: (_tools: unknown, opts?: Record<string, unknown>) => {
        bindOptsLog.push(opts);
        return {
          invoke: async (msgs: Array<{ content?: unknown }>) => {
            toolThreeAttempts += 1;
            if (toolThreeAttempts < 3) {
              return new AIMessage({
                content: "",
                response_metadata: { finish_reason: "length" },
              });
            }
            const lastMsgText = String(msgs[msgs.length - 1]?.content ?? "");
            expect(lastMsgText).toMatch(/no visible text and no tool calls/i);
            return new AIMessage({
              content: "",
              tool_calls: [{ id: "tc_3", name: "upsert_service", args: { label: "API" } }],
            });
          },
        };
      },
    });
    const thirdTryToolRes = await invokeWithToolsRecovery(
      thirdTryToolLlm,
      [],
      [new HumanMessage("add service")],
    );
    expect(toolThreeAttempts).toBe(3);
    expect(bindOptsLog[bindOptsLog.length - 1]).toEqual({ parallel_tool_calls: false });
    expect((thirdTryToolRes as AIMessage).tool_calls).toHaveLength(1);

    let alwaysEmptyToolCount = 0;
    const alwaysEmptyToolLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage("unused"),
      bindTools: () => ({
        invoke: async () => {
          alwaysEmptyToolCount += 1;
          return new AIMessage("");
        },
      }),
    });
    const stillEmptyToolRes = await invokeWithToolsRecovery(
      alwaysEmptyToolLlm,
      [],
      [new HumanMessage("add service")],
    );
    expect(alwaysEmptyToolCount).toBe(3);
    expect(stillEmptyToolRes.content).toBe("");
  });

  it("includes WebPage section traversal in architectOrchestrator and does not jump to websocketAgent on non-WS 'room' mentions", async () => {
    let capturedArchitectPrompt = "";
    const fallbackLlm = z.custom<SupportedChatModel>().parse({
      invoke: async (msgs: Array<{ content?: unknown }>) => {
        capturedArchitectPrompt = String(msgs?.[0]?.content ?? "");
        // Return unparseable text to exercise inferNextArchitectDecision fallback
        return new AIMessage("not-json");
      },
      bindTools: () => ({ invoke: async () => new AIMessage("done") }),
    });

    const { architectOrchestrator } = createAgentNodes(fallbackLlm);
    const snapshot = {
      rawNodes: [
        {
          nodeId: "page-signup",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            label: "/signup",
            route: "/signup",
            sections: [
              {
                id: "sec-main",
                name: "Main Content",
                actions: [
                  {
                    id: "act-1",
                    name: "signUpSubmit",
                    event: "click" as const,
                    actionSteps: [
                      { id: "st-1", order: 1, type: "api_call" as const },
                    ],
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

    const res = await architectOrchestrator(
      makeBaseState({
        canvasSnapshot: snapshot,
        messages: [new HumanMessage("fix the signup page form and remove room for errors")],
        activeSpecialistTask: {
          specialist: "webPage",
          instruction: "Fix /signup page form and auth submit action (no room for errors).",
        },
      }),
      {},
    );

    expect(capturedArchitectPrompt).toContain("WEBPAGE SECTION TRAVERSAL");
    expect(capturedArchitectPrompt).toContain("signUpSubmit");
    expect(capturedArchitectPrompt).toContain("DELEGATED END-TO-END TASK TO IMPLEMENT");
    expect(res.activeSpecialistTask?.specialist).not.toBe("websocket");
    expect(res.activeSpecialistTask?.specialist).toBe("auth");
  });
});
