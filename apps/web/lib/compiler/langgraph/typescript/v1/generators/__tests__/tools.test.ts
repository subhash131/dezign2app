import { describe, it, expect } from "vitest";
import { buildToolsFile } from "../tools";
import type { CompileContext, ToolMeta } from "../../types";
import type { ToolNodeData } from "@workspace/canvas";

function makeContext(toolNodes: Array<{ id: string; data: ToolNodeData }>): CompileContext {
  return {
    input: {
      graphLabel: "TestGraph",
      stateChannels: [],
      inputChannels: [],
      nodes: [],
      edges: [],
      dbPackageName: "@workspace/db",
    },
    llmNodes: [],
    toolNodes,
    agentNodes: [],
    stepNodes: [],
    memoryNodes: [],
    middlewareNodes: [],
    hasMemory: false,
    hasTools: toolNodes.length > 0,
    hasHumanInLoop: false,
    usesMessages: true,
    agentLLMMap: new Map(),
    agentToolsMap: new Map(),
    agentMiddlewareMap: new Map(),
    agentMemoryMap: new Map(),
    routerStepIds: new Set(),
    graphId: "test_graph",
  };
}

describe("buildToolsFile", () => {
  it("compiles an inline pipeline tool binding input.* into step operations and returning returnBinding", () => {
    const toolData: ToolNodeData = {
      label: "Lookup Order",
      toolId: "tool_lookup_order",
      name: "lookup_order",
      description: "Fetch order details from DB and enrich with API status",
      source: "inline",
      implementationMode: "pipeline",
      inputSchema: JSON.stringify({
        type: "object",
        properties: {
          orderId: { type: "string", description: "Order ID to fetch" },
        },
        required: ["orderId"],
      }),
      pipelineSteps: [
        {
          id: "step_db_1",
          type: "db_operation",
          label: "fetchOrder",
          name: "fetchOrder",
          outputVariable: "orderRow",
          declarationKind: "const",
          tableNodeId: "orders",
          operationId: "findUnique",
          inputBindings: [
            {
              argName: "id",
              source: { kind: "req_body", field: "orderId" },
            },
          ],
        },
        {
          id: "step_api_2",
          type: "external_call",
          label: "fetchCarrierStatus",
          name: "fetchCarrierStatus",
          outputVariable: "carrierStatus",
          declarationKind: "const",
          inputBindings: [
            {
              argName: "url",
              source: { kind: "inline", value: "https://carrier.example.com/track" },
            },
            {
              argName: "method",
              source: { kind: "inline", value: "POST" },
            },
            {
              argName: "body",
              source: { kind: "step_output", stepId: "step_db_1", field: "trackingNumber" },
            },
          ],
        },
      ],
      returnBinding: {
        argName: "returnValue",
        source: { kind: "step_output", stepId: "step_api_2", field: "" },
      },
    };

    const metaMap = new Map<string, ToolMeta>([
      ["tool_lookup_order", { varName: "lookupOrderTool" }],
    ]);

    const code = buildToolsFile(
      makeContext([{ id: "tool_lookup_order", data: toolData }]),
      metaMap,
    );

    expect(code).toContain(`import { tool } from "@langchain/core/tools";`);
    expect(code).toContain(`import { z } from "zod";`);
    expect(code).toContain(`import { db } from "@workspace/db";`);
    expect(code).toContain(`export const lookupOrderTool = tool(`);
    expect(code).toContain(`id: input.orderId`);
    expect(code).toContain(`await db.orders.findUnique`);
    expect(code).toContain(`https://carrier.example.com/track`);
    expect(code).toContain(`JSON.stringify(orderRow?.trackingNumber)`);
    expect(code).toContain(`return carrierStatus;`);
    expect(code).toContain(`orderId: z.string()`);
  });

  it("compiles returnType command and errorHandling retries around pipeline tools", () => {
    const toolData: ToolNodeData = {
      label: "Update Status",
      toolId: "tool_update_status",
      name: "update_status",
      description: "Update state via Command",
      source: "inline",
      implementationMode: "pipeline",
      returnType: "command",
      commandConfig: {
        stateUpdates: [{ channelKey: "status", mode: "set" }],
      },
      errorHandling: {
        enabled: true,
        retryCount: 2,
        customErrorMessage: "Failed to update status",
      },
      pipelineSteps: [
        {
          id: "step_var_1",
          type: "variable",
          label: "computeStatus",
          name: "computeStatus",
          outputVariable: "nextStatus",
          variableOperation: "declare",
          declarationKind: "const",
          variableDataType: "string",
          inputBindings: [
            {
              argName: "value",
              source: { kind: "inline", value: "approved" },
            },
          ],
        },
      ],
    };

    const metaMap = new Map<string, ToolMeta>([
      ["tool_update_status", { varName: "updateStatusTool" }],
    ]);

    const code = buildToolsFile(
      makeContext([{ id: "tool_update_status", data: toolData }]),
      metaMap,
    );

    expect(code).toContain(`import { Command } from "@langchain/langgraph";`);
    expect(code).toContain(`const maxAttempts = 3;`);
    expect(code).toContain(`throw new Error("Failed to update status");`);
    expect(code).toContain(`return new Command({`);
    expect(code).toContain(`status: toolResult,`);
  });

  it("preserves api_endpoint and legacy functionBody compilation paths", () => {
    const apiTool: ToolNodeData = {
      label: "Webhook Tool",
      toolId: "tool_api",
      name: "webhook_tool",
      description: "Calls API",
      source: "api_endpoint",
      endpointUrl: "https://api.example.com/run",
    };

    const codeTool: ToolNodeData = {
      label: "Legacy Code Tool",
      toolId: "tool_code",
      name: "legacy_code",
      description: "Runs custom function body",
      source: "inline",
      implementationMode: "code",
      functionBody: `return { echoed: input };`,
    };

    const metaMap = new Map<string, ToolMeta>([
      ["tool_api", { varName: "webhookTool" }],
      ["tool_code", { varName: "legacyCodeTool" }],
    ]);

    const code = buildToolsFile(
      makeContext([
        { id: "tool_api", data: apiTool },
        { id: "tool_code", data: codeTool },
      ]),
      metaMap,
    );

    expect(code).toContain(`fetch("https://api.example.com/run"`);
    expect(code).toContain(`return { echoed: input };`);
  });

  it("derives Zod schema from inputFields when inputSchema is omitted", () => {
    const toolData: ToolNodeData = {
      label: "Add",
      toolId: "tool_add",
      name: "add",
      description: "Add two numbers",
      source: "inline",
      implementationMode: "code",
      inputFields: [
        { id: "1", name: "a", type: "number", required: true, description: "First" },
        { id: "2", name: "b", type: "number", required: false },
      ],
      functionBody: `return { result: Number(input.a) + Number(input.b) };`,
    };

    const code = buildToolsFile(
      makeContext([{ id: "tool_add", data: toolData }]),
      new Map([["tool_add", { varName: "add" }]]),
    );

    expect(code).toContain(`a: z.number().describe("First"),`);
    expect(code).toContain(`b: z.number().optional(),`);
  });

  it("infers Zod schema fields from input.* usages when inputSchema and inputFields are empty", () => {
    const toolData: ToolNodeData = {
      label: "Multiply",
      toolId: "tool_mul",
      name: "multiply",
      description: "Multiply two numbers",
      source: "inline",
      implementationMode: "code",
      functionBody: `return { result: Number(input.a) * Number(input.b) };`,
    };

    const code = buildToolsFile(
      makeContext([{ id: "tool_mul", data: toolData }]),
      new Map([["tool_mul", { varName: "multiply" }]]),
    );

    expect(code).toContain(`a: z.number(),`);
    expect(code).toContain(`b: z.number(),`);
  });

  it("compiles a transform pipeline step referencing a Transformer node via functionRef", () => {
    const toolData: ToolNodeData = {
      label: "add",
      toolId: "tool_calc_add",
      name: "add",
      description: "Add two numbers",
      source: "inline",
      implementationMode: "pipeline",
      inputFields: [
        { id: "f1", name: "a", type: "number", required: true },
        { id: "f2", name: "b", type: "number", required: true },
      ],
      pipelineSteps: [
        {
          id: "step_tr_add",
          type: "transform",
          label: "addNumbers",
          name: "addNumbers",
          transformerNodeId: "tr_add_numbers",
          functionRef: {
            name: "addNumbers",
            importPath: "@workspace/transformers",
            isGlobal: true,
          },
          outputVariable: "sumResult",
          declarationKind: "const",
          inputBindings: [
            { argName: "a", source: { kind: "req_body", field: "a" } },
            { argName: "b", source: { kind: "req_body", field: "b" } },
          ],
        },
      ],
      returnBinding: {
        argName: "returnValue",
        source: { kind: "step_output", stepId: "step_tr_add", field: "" },
      },
    };

    const code = buildToolsFile(
      makeContext([{ id: "tool_calc_add", data: toolData }]),
      new Map([["tool_calc_add", { varName: "addTool" }]]),
    );

    expect(code).toContain(`import { addNumbers } from "@workspace/transformers";`);
    expect(code).toContain(`const sumResult = addNumbers({`);
    expect(code).toContain(`a: input.a,`);
    expect(code).toContain(`b: input.b,`);
    expect(code).toContain(`return sumResult;`);
  });

  it("preserves underscores in snake_case tool input bindings (e.g. field_1 -> input.field_1)", () => {
    const toolData: ToolNodeData = {
      label: "my_tool",
      toolId: "tool_hock_waj",
      name: "my_tool",
      description: "Format tool input",
      source: "inline",
      implementationMode: "pipeline",
      inputFields: [{ id: "f1", name: "field_1", type: "string", required: true }],
      inputSchema: JSON.stringify({
        type: "object",
        properties: { field_1: { type: "string" } },
        required: ["field_1"],
      }),
      pipelineSteps: [
        {
          id: "step_tr_tool",
          type: "transform",
          label: "formatToolInput",
          name: "formatToolInput",
          transformerNodeId: "tr_format",
          functionRef: {
            name: "formatToolInput",
            importPath: "@workspace/transformers",
            isGlobal: true,
          },
          outputVariable: "formattedInput",
          declarationKind: "const",
          inputBindings: [
            { argName: "value", source: { kind: "req_body", field: "field_1" } },
          ],
        },
      ],
      returnBinding: {
        argName: "returnValue",
        source: { kind: "step_output", stepId: "step_tr_tool", field: "" },
      },
    };

    const code = buildToolsFile(
      makeContext([{ id: "tool_hock_waj", data: toolData }]),
      new Map([["tool_hock_waj", { varName: "myTool" }]]),
    );

    expect(code).toContain(`field_1: z.string(),`);
    expect(code).toContain(`value: input.field_1,`);
    expect(code).not.toContain(`input.field1`);
  });
});
