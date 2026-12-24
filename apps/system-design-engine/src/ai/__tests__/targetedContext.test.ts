import { describe, expect, it, vi } from "vitest";
import type { CanvasContextReference } from "@workspace/types";
import { api } from "@workspace/backend/_generated/api";
import { formatReferencedEntitiesBlock } from "../prompts/canvasContext";
import { buildChatAssistantPrompt } from "../prompts/agentControl";
import { systemPromptTemplate } from "../prompts/canvasBuild";
import { formatCanvasState, formatToolCallLog } from "../utils";
import { inspectCanvasGraphTool } from "../tools/nodes";
import { resolveReferencedEntitiesForTurn } from "../../routes/canvas-ai";

const { mockQuery } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
}));

vi.mock("../utils", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../utils")>();
  return {
    ...orig,
    getConvexClient: () =>
      ({ query: mockQuery }) as unknown as ReturnType<typeof orig.getConvexClient>,
  };
});

describe("Targeted context references in system-design-engine", () => {
  const sampleRefs: CanvasContextReference[] = [
    {
      kind: "node",
      id: "service_orders",
      name: "Orders Service",
      nodeType: "service",
    },
    {
      kind: "endpoint",
      id: "ep_create_order",
      name: "POST /orders",
      parentNodeId: "service_orders",
      parentNodeName: "Orders Service",
      method: "POST",
    },
    {
      kind: "testCase",
      id: "tc_order_201",
      name: "Create Order 201",
      targetNodeId: "service_orders",
    },
    {
      kind: "subItem",
      subKind: "sectionAction",
      id: "act_submit",
      name: "submitOrder",
      path: "Checkout Page > Main Content > Actions > submitOrder",
      parentNodeId: "page_checkout",
      parentNodeName: "Checkout Page",
      parentNodeType: "webPage",
      ancestorIds: ["sec_main"],
    },
  ];

  it("formats referenced entities with exact IDs and names into prompts", () => {
    const block = formatReferencedEntitiesBlock(sampleRefs);
    expect(block).toContain('id="service_orders"');
    expect(block).toContain('"Orders Service"');
    expect(block).toContain('id="ep_create_order"');
    expect(block).toContain('parentNodeId="service_orders"');
    expect(block).toContain('id="tc_order_201"');
    expect(block).toContain('[subItem:sectionAction] "Checkout Page > Main Content > Actions > submitOrder"');
    expect(block).toContain('ancestorIds=["sec_main"]');

    const chatPrompt = buildChatAssistantPrompt("### EXISTING CANVAS NODES (1)", undefined, {
      referencedEntities: sampleRefs,
    });
    expect(chatPrompt).toContain("USER-REFERENCED TARGET ENTITIES");
    expect(chatPrompt).toContain("service_orders");
    expect(chatPrompt).toContain("data.customDependencies");

    const buildPrompt = systemPromptTemplate(
      "### EXISTING CANVAS NODES (1)",
      undefined,
      undefined,
      1,
      undefined,
      undefined,
      true,
      sampleRefs,
    );
    expect(buildPrompt).toContain("USER-REFERENCED TARGET ENTITIES");
    expect(buildPrompt).toContain("ep_create_order");
  });

  it("formats targeted test cases inside formatCanvasState", () => {
    const formatted = formatCanvasState({
      nodes: [
        {
          id: "service_orders",
          nodeId: "service_orders",
          type: "service",
          data: { label: "Orders Service" },
          position: { x: 0, y: 0 },
        },
      ],
      edges: [],
      endpoints: [
        {
          id: "ep_create_order",
          nodeId: "service_orders",
          type: "POST",
          name: "/orders",
        },
      ],
      testCases: [
        {
          id: "tc_order_201",
          name: "Create Order 201",
          targetNodeId: "service_orders",
          expectedStatus: 201,
          request: { body: { sku: "abc", qty: 2 } },
          expectedBody: { ok: true },
        },
      ],
    });

    expect(formatted).toContain("### TEST CASES (1)");
    expect(formatted).toContain('Create Order 201** (id="tc_order_201"');
    expect(formatted).toContain("expectedStatus=201");
    expect(formatted).toContain('"sku":"abc"');
  });

  it("routes inspect_canvas_graph with filters to getTargetedBackendElements", async () => {
    mockQuery.mockReset();
    mockQuery.mockResolvedValue({
      nodes: [
        {
          nodeId: "service_orders",
          type: "service",
          position: { x: 0, y: 0 },
          data: { label: "Orders Service" },
        },
      ],
      edges: [],
      endpoints: [
        {
          id: "ep_create_order",
          nodeId: "service_orders",
          type: "POST",
          name: "/orders",
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    const output = await inspectCanvasGraphTool.invoke(
      {
        nodeIds: ["service_orders"],
        includeConnectedEdges: true,
      },
      {
        configurable: {
          state: {
            projectId: "proj_1",
            convexUrl: "https://example.convex.cloud",
            token: "tok_123",
          },
        },
      },
    );

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenCalledWith(api.canvas.getTargetedBackendElements, {
      projectId: "proj_1",
      nodeIds: ["service_orders"],
      includeConnectedEdges: true,
    });
    expect(output).toContain("Orders Service");
  });

  it("carries forward multiple @ references across follow-up clarification turns and clears on new unrelated turns", () => {
    const pageRef: CanvasContextReference = {
      kind: "node",
      id: "page_demo",
      name: "demo-page",
      nodeType: "webPage",
    };
    const svcRef: CanvasContextReference = {
      kind: "node",
      id: "service_orders",
      name: "Orders Service",
      nodeType: "service",
    };

    const followUpRefs = resolveReferencedEntitiesForTurn(
      [
        {
          role: "user",
          content: "add a new action on @demo-page calling @Orders Service",
          references: [pageRef, svcRef],
        },
        {
          role: "assistant",
          content: "What should the action be called?",
        },
        {
          role: "user",
          content: "demo action",
          references: [],
        },
      ],
      undefined,
    );
    expect(followUpRefs.map((r) => r.id)).toEqual(["page_demo", "service_orders"]);

    // New turn after completed non-question response does not inherit stale refs
    const unrelatedTurnRefs = resolveReferencedEntitiesForTurn(
      [
        {
          role: "user",
          content: "add a new action on @demo-page",
          references: [pageRef],
        },
        {
          role: "assistant",
          content: "Added demo action to demo-page.",
        },
        {
          role: "user",
          content: "create a new billing service",
          references: [],
        },
      ],
      undefined,
    );
    expect(unrelatedTurnRefs).toEqual([]);

    const erroredContinuationRefs = resolveReferencedEntitiesForTurn(
      [
        {
          role: "user",
          content: "fix @demo-page submit action",
          references: [pageRef],
        },
        {
          role: "assistant",
          content:
            "Sorry, I encountered an error while designing the architecture: network error",
        },
        {
          role: "user",
          content: "Continue",
          references: [],
        },
      ],
      undefined,
    );
    expect(erroredContinuationRefs.map((r) => r.id)).toEqual(["page_demo"]);
  });

  it("includes full compiled TypeScript preview alongside raw JSON for transformer nodes in formatCanvasState", () => {
    const formatted = formatCanvasState({
      nodes: [
        {
          id: "tr_uuid",
          type: "transformer",
          position: { x: 490, y: 60 },
          data: {
            label: "generateUuid",
            functionName: "generateUuid",
            scope: "global",
            logicMode: "code",
            isAsync: false,
            packageImports: [
              { id: "uuid", packageName: "uuid", namedImports: ["v4"] },
            ],
            customDependencies: [
              { name: "uuid", version: "^11.1.0", isDev: false, source: "manual" },
            ],
            inputSchema: [
              { id: "tparam-1", name: "inputId", type: "string", required: true },
            ],
            returnSchema: [
              { id: "tret-1", name: "id", type: "string", required: true },
            ],
            code: "return { id: inputId || v4() };",
          },
        },
      ],
      edges: [],
      endpoints: [],
      events: [],
      testCases: [],
    });

    expect(formatted).toContain("installedPackages=[uuid@^11.1.0]");
    expect(formatted).toContain("data: ");
    expect(formatted).toContain("compiledCode:");
    expect(formatted).toContain('import { v4 } from "uuid";');
    expect(formatted).toContain("export interface GenerateUuidInput {");
    expect(formatted).toContain("  inputId: string;");
    expect(formatted).toContain("export interface GenerateUuidOutput {");
    expect(formatted).toContain("  id: string;");
    expect(formatted).toContain(
      "export function generateUuid({ inputId }: GenerateUuidInput): GenerateUuidOutput {",
    );
    expect(formatted).toContain("  return { id: inputId || v4() };");
  });

  it("formats inspect_canvas_graph and patch_node_data logs with specific target titles or intent", () => {
    const labels = new Map<string, string>([
      ["page_home", "/home"],
      ["ws_chat", "WebSocket"],
    ]);

    expect(
      formatToolCallLog("inspect_canvas_graph", { nodeIds: ["page_home", "ws_chat"] }, labels),
    ).toBe("Inspecting /home, WebSocket");

    expect(
      formatToolCallLog(
        "inspect_canvas_graph",
        { intent: "Inspect the /home sendMessage action and WebSocket client emit" },
        labels,
      ),
    ).toBe("Inspecting the /home sendMessage action and WebSocket client emit");

    expect(
      formatToolCallLog(
        "inspect_canvas_graph",
        { endpointRefs: [{ nodeId: "svc_1", endpointId: "ep_send" }] },
        new Map([["svc_1", "ChatService"]]),
      ),
    ).toBe("Inspecting ChatService:ep_send");

    expect(formatToolCallLog("inspect_canvas_graph", {})).toBe(
      "Inspecting live canvas architecture",
    );

    expect(formatToolCallLog("patch_node_data", { nodeId: "page_home" }, labels)).toBe(
      "Patching node /home",
    );
  });
});
