import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { v } from "convex/values";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { webPageConvexDataValidator } from "@workspace/backend/schema/canvasValidators";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import { getActionBodyGenerator } from "../tools";
import {
  convexValidatorToZod,
  getAuthoritativeEdgeDataSchema,
  getAuthoritativeEndpointSchema,
  getAuthoritativeNodeSchema,
  safeParseWebPageData,
} from "../tools/convexSchemaAdapter";
import {
  formatSingleNodeSchemaContract,
  getAllowedNodePatchKeys,
  validateNodeDataAgainstSchema,
  validateNodePatchAgainstSchema,
} from "../tools/nodeSchemaContext";

function makeBaseState(messages: Array<HumanMessage | AIMessage>): typeof GraphAnnotation.State {
  return {
    messages,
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
    directCanvasEdit: true,
    directEditDomains: [],
    directEditPlan: [],
    referencedEntities: [],
    activeBuilder: "canvasAgent",
    specialistQueue: [],
    activeSpecialistTask: null,
    architectAction: "idle",
    architectDispatchCount: 0,
    completedSpecialistSteps: [],
    verifyRetries: 0,
    lastVerifyToolCallCount: 0,
    toolCallCount: 0,
    verificationResult: {
      passed: true,
      missingItems: [],
      canRetry: false,
      auditWarnings: [],
      summary: "",
    },
  };
}

describe("Convex validator reuse in system-design-engine", () => {
  it("accepts metadata and all Convex webPageConvexDataValidator fields without manual duplication", () => {
    const samplePageData = {
      label: "/login",
      route: "/login",
      accessType: "public",
      requireAuth: false,
      isAuthPage: true,
      isWebPage: true,
      activeSectionId: "sec_1",
      metadata: {
        sectionsUpdatedAt: 1766455000000,
      },
      sections: [
        {
          id: "sec_1",
          name: "Main Content",
          actions: [],
        },
      ],
    };

    const schemaCheck = validateNodeDataAgainstSchema("webPage", samplePageData);
    expect(schemaCheck.ok).toBe(true);

    const parsed = safeParseWebPageData(samplePageData);
    expect(parsed.success).toBe(true);

    const allowedPatchKeys = getAllowedNodePatchKeys("webPage");
    for (const convexKey of Object.keys(webPageConvexDataValidator.fields)) {
      expect(allowedPatchKeys.has(convexKey)).toBe(true);
    }
    expect(allowedPatchKeys.has("metadata")).toBe(true);

    const patchCheck = validateNodePatchAgainstSchema(
      "webPage",
      samplePageData,
      ["metadata", "activeSectionId"],
    );
    expect(patchCheck.ok).toBe(true);

    const badPatch = validateNodePatchAgainstSchema(
      "webPage",
      { ...samplePageData, intent: "should fail" },
      ["intent"],
    );
    expect(badPatch.ok).toBe(false);
    expect(badPatch.message).toContain("intent");
  });

  it("converts arbitrary Convex v.* validators into strict Zod schemas dynamically", () => {
    const customConvexValidator = v.object({
      label: v.string(),
      mode: v.optional(v.union(v.literal("fast"), v.literal("strict"))),
      tags: v.optional(v.array(v.string())),
      meta: v.optional(v.record(v.string(), v.any())),
    });

    const converted = convexValidatorToZod(customConvexValidator);
    expect(
      converted.safeParse({
        label: "Test",
        mode: "fast",
        tags: ["a"],
        meta: { sectionsUpdatedAt: 123 },
      }).success,
    ).toBe(true);

    expect(
      converted.safeParse({
        label: "Test",
        mode: "invalid_mode",
      }).success,
    ).toBe(false);

    expect(
      converted.safeParse({
        label: "Test",
        unrecognizedKey: true,
      }).success,
    ).toBe(false);
  });

  it("preserves LangGraph topology superRefine on getAuthoritativeNodeSchema('langgraph')", () => {
    const lgSchema = getAuthoritativeNodeSchema("langgraph");
    expect(lgSchema).toBeDefined();

    const invalidTopology = validateNodeDataAgainstSchema("langgraph", {
      label: "Agent",
      graphSteps: [{ id: "s1", name: "Step 1", type: "llm_call" }],
      graphEdges: [{ id: "e1", source: "missing_step", target: "END" }],
    });
    expect(invalidTopology.ok).toBe(false);
    expect(invalidTopology.message).toContain("missing_step");
  });

  it("injects target node schema contract into patchNodeDataGenerator and strips leaked intent keys", async () => {
    let capturedSystemPrompt = "";
    const stubModel = z.custom<SupportedChatModel>().parse({
      bindTools: (boundTools: StructuredToolInterface[]) => {
        const toolName = boundTools[0]?.name ?? "build_patch_node_data_fields";
        return {
          invoke: async (msgs: Array<{ content?: unknown }>) => {
            capturedSystemPrompt = String(msgs[0]?.content ?? "");
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_1",
                  name: toolName,
                  args: {
                    nodeId: "page_login",
                    dataPatch: {
                      intent: "Should be stripped",
                      isAuthPage: true,
                      renderMode: "client",
                    },
                  },
                },
              ],
            });
          },
        };
      },
      invoke: vi.fn(async () => new AIMessage({ content: "{}" })),
    });

    const gen = getActionBodyGenerator("patch_node_data");
    expect(gen).toBeDefined();

    const expanded = (await gen!.generateFromRaw(
      {
        nodeId: "page_login",
        intent: "Mark /login as client-rendered auth page",
      },
      {
        toolName: "patch_node_data",
        state: makeBaseState([new HumanMessage("Update /login page")]),
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes: [
          {
            id: "page_login",
            type: "webPage",
            data: { label: "/login", route: "/login", metadata: { sectionsUpdatedAt: 1 } },
          },
        ],
        edges: [],
        endpoints: [],
        events: [],
        llm: stubModel,
      },
    )) as { nodeId: string; dataPatch: Record<string, unknown> };

    const contractSnippet = formatSingleNodeSchemaContract("webPage", 200);
    expect(contractSnippet).toContain("`webPage`:");
    expect(capturedSystemPrompt).toContain("Allowed target node schema fields:");
    expect(capturedSystemPrompt).toContain("`webPage`:");
    expect(expanded.nodeId).toBe("page_login");
    expect(expanded.dataPatch).toEqual({
      isAuthPage: true,
      renderMode: "client",
    });
    expect("intent" in expanded.dataPatch).toBe(false);
  });

  it("reuses Convex edge and endpoint validators (including hook edge fields) across all edge/endpoint tools", () => {
    const edgeSchema = getAuthoritativeEdgeDataSchema();
    const edgeParsed = edgeSchema.safeParse({
      isHookSubscription: true,
      hookId: "hook_1",
      hookScope: "app",
      hookName: "useAuth",
      hookType: "custom",
    });
    expect(edgeParsed.success).toBe(true);

    const epSchema = getAuthoritativeEndpointSchema();
    const epParsed = epSchema.safeParse({
      id: "ep_1",
      name: "/orders",
      type: "POST",
      method: "POST",
      route: "/orders",
      requireAuth: true,
      pipelineSteps: [{ id: "s1", name: "Verify Auth", type: "auth_verify" }],
    });
    expect(epParsed.success).toBe(true);
  });
});
