import { describe, expect, it, vi } from "vitest";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { SupportedChatModel } from "../llmFactory";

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
  };
});

import { auditCanvasInvariants, createAgentNodes } from "../agent/agentNodes";
import { createRequirementsAndPlanNodes } from "../agent/requirementsAndPlanNodes";
import { invokeTextOnlyLLM, sanitizeMessages } from "../agent/utils";
import { routeAfterIntent } from "../agent/router";
import { GraphAnnotation } from "../state";

describe("AI Architect workflow coordination (Phase 0 & Phase 1)", () => {
  it("routes terse/rude web app requests to capability discovery even if dummy specs exist", async () => {
    const invokedPrompts: string[] = [];
    const mockLlm = {
      bindTools: vi.fn(() => mockLlm),
      invoke: vi.fn(async (messages: Array<{ content: unknown }>) => {
        const sys = String(messages[0]?.content ?? "");
        invokedPrompts.push(sys);
        if (sys.includes("Analyze the user's latest message")) {
          return new AIMessage(
            JSON.stringify({
              intent: "CREATE_SYSTEM",
              affectsRequirements: false,
              readyForRequirementsSync: true,
              planDecision: "not_applicable",
            }),
          );
        }
        return new AIMessage(
          "1. Public/unsecured or Protected? 2. Public & private pages? 3. BetterAuth v1.6 options.",
        );
      }),
    } as unknown as SupportedChatModel;

    const agentNodes = createAgentNodes(mockLlm);
    const reqNodes = createRequirementsAndPlanNodes(mockLlm);

    // Simulate stale dummy fallback specs + vague/rude user messages
    const baseState = {
      projectId: "proj_1",
      convexUrl: "https://mock.convex.cloud",
      messages: [
        new HumanMessage("hey create a web app"),
        new HumanMessage("boss"),
        new HumanMessage("you are dumb"),
      ],
      requirements: {
        functional: ["Phase 1 architecture defined via approved design specification"],
        nonFunctional: [],
        assumptions: [],
        status: "confirmed" as const,
      },
      implementationPlan: { content: "", status: "none" as const },
    } as unknown as typeof GraphAnnotation.State;

    const intentUpdate = await agentNodes.intentIdentifier(baseState, {});
    expect(intentUpdate.readyForRequirementsSync).toBe(false);
    expect(intentUpdate.requirements?.status).toBe("pending");

    const mergedState = { ...baseState, ...intentUpdate };
    expect(routeAfterIntent(mergedState)).toBe("requirementsAgent");

    const reqRes = await reqNodes.requirementsAgent(mergedState, {});
    expect(reqRes.messages).toHaveLength(1);
    expect(String(reqRes.messages[0]?.content)).toContain("<!-- DISCOVERY_CARD -->");
    const interviewPrompt = invokedPrompts[1] ?? "";
    expect(interviewPrompt).toContain("Public / Unsecured");
    expect(interviewPrompt).toContain("BetterAuth (v1.6)");
    expect(interviewPrompt).toContain("Global RBAC");
    expect(interviewPrompt).toContain("Organizations");

    // Submitting Confirmed Design Input from the editable card routes to syncRequirements -> planAgent
    const confirmUpdate = await agentNodes.intentIdentifier(
      {
        ...mergedState,
        messages: [
          new HumanMessage("Confirmed Design Input:\nSecurity: Protected\nPages:\n- / | Home | public"),
        ],
        requirements: {
          functional: [],
          nonFunctional: [],
          assumptions: [],
          status: "confirmed" as const,
        },
      } as unknown as typeof GraphAnnotation.State,
      {},
    );
    expect(confirmUpdate.readyForRequirementsSync).toBe(true);
    expect(confirmUpdate.requirements?.status).toBe("pending");
    expect(routeAfterIntent({ ...mergedState, ...confirmUpdate })).toBe("syncRequirements");
  });

  it("closes reflectAgent cleanly without tool-calling directives when tool limit is reached", async () => {
    let capturedSystemPrompt = "";
    let capturedMessages: Array<{ type?: string; tool_calls?: unknown }> = [];
    const mockLlm = {
      bindTools: vi.fn(() => {
        throw new Error("bindTools should not be called when allowMoreToolCalls is false");
      }),
      invoke: vi.fn(async (messages: Array<{ type?: string; content: unknown; tool_calls?: unknown }>) => {
        capturedSystemPrompt = String(messages[0]?.content ?? "");
        capturedMessages = messages;
        return new AIMessage("Built WebApp and pages cleanly. Ready for your review.");
      }),
    } as unknown as SupportedChatModel;

    const agentNodes = createAgentNodes(mockLlm);
    const threeToolTurns = [
      new HumanMessage("Build app"),
      new AIMessage({ content: "", tool_calls: [{ id: "1", name: "t1", args: {} }] }),
      new AIMessage({ content: "", tool_calls: [{ id: "2", name: "t2", args: {} }] }),
      new AIMessage({ content: "", tool_calls: [{ id: "3", name: "t3", args: {} }] }),
    ];

    const res = await agentNodes.reflectAgent(
      {
        projectId: "proj_1",
        convexUrl: "https://mock.convex.cloud",
        messages: threeToolTurns,
        implementationPlan: { content: "Plan", status: "schema_approved" },
      } as unknown as typeof GraphAnnotation.State,
      {},
    );

    expect(res.messages).toHaveLength(1);
    expect(capturedSystemPrompt).toContain("Reply with plain markdown text only.");
    expect(capturedSystemPrompt).not.toContain("CRITICAL: Execute real tool calls");
    expect(
      capturedMessages.some(
        (m) => Array.isArray(m.tool_calls) && m.tool_calls.length > 0,
      ),
    ).toBe(false);
    expect(res.implementationPlan?.status).toBe("nodes_built");
  });

  it("audits dangling zone redirect routes and protected pages wired to public zones", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "app_1",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "WebApp",
            zones: [
              { id: "public", handleId: "public-in", accessType: "public" },
              {
                id: "private",
                handleId: "private-in",
                accessType: "protected",
                rule: { redirects: { unauthenticated: "/login" } },
              },
            ],
          },
        },
        {
          nodeId: "page_dash",
          type: "webPage",
          position: { x: 200, y: 0 },
          data: {
            label: "Dashboard",
            route: "/dashboard",
            accessType: "private",
            requireAuth: true,
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "e_bad",
          source: "app_1",
          target: "page_dash",
          type: "connection",
          sourceHandle: "public-in",
          targetHandle: "page-in",
        },
      ],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(warnings.some((w) => w.includes('redirects to "/login"'))).toBe(true);
    expect(warnings.some((w) => w.includes('wired to public zone "public"'))).toBe(true);
  });

  it("strips tool log noise and recovers from 400 Tool choice is none errors via invokeTextOnlyLLM", async () => {
    const cleaned = sanitizeMessages([
      new HumanMessage("create a web app"),
      new AIMessage(
        "*🔧 Tool used: `upsert_web_app`* created\nSorry, I encountered an error while designing the architecture: API request failed (500): Internal Server Error: 400 Tool choice is none, but model called a tool\nHere is what I need next.",
      ),
    ]);
    expect(String(cleaned[1]?.content)).toBe("Here is what I need next.");

    const boundInvoke = vi.fn(async () =>
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call_1", name: "deliver_response", args: { content: "Recovered response" } }],
      }),
    );
    const mockLlm = {
      invoke: vi.fn(async () => {
        throw new Error("400 Tool choice is none, but model called a tool");
      }),
      bindTools: vi.fn(() => ({ invoke: boundInvoke })),
    } as unknown as SupportedChatModel;

    const result = await invokeTextOnlyLLM(mockLlm, [new HumanMessage("hi")]);
    expect(String(result.content)).toBe("Recovered response");
    expect(boundInvoke).toHaveBeenCalledTimes(1);
  });
});
