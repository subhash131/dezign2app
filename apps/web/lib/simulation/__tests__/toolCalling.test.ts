import { describe, it, expect } from "vitest";
import type { LangGraphCanvasNode, ToolNode } from "@workspace/canvas";
import { buildLLMToolDefinitions, executeConnectedToolCall } from "../toolCalling";
import { mergeGlobalTransformerNodes } from "../transformerRuntime";

const clone = <T>(val: T): T =>
  val === undefined ? val : JSON.parse(JSON.stringify(val));

function makeSquareTransformerNode(): LangGraphCanvasNode {
  return {
    id: "transformer-f5b348da-2cb5-47ee-8f00-d171bd7a7129",
    type: "transformer",
    position: { x: 0, y: 0 },
    data: {
      label: "squareNumber",
      functionName: "squareNumber",
      scope: "global",
      isAsync: false,
      logicMode: "code",
      inputSchema: [{ id: "p_n", name: "n", type: "number", required: true }],
      returnSchema: [{ id: "r_res", name: "result", type: "number", required: true }],
      code: "const num = Number(n);\nreturn { result: num * num };",
    },
  } as LangGraphCanvasNode;
}

function makeSquareToolNode(
  overrides: Partial<ToolNode["data"]> = {},
): ToolNode {
  return {
    id: "tool_calc_square",
    type: "langgraph_tool",
    position: { x: 0, y: 0 },
    data: {
      toolId: "tool_calc_square",
      label: "square_finder",
      name: "square_finder",
      description: "Find the square of a number n (returns n * n).",
      source: "inline",
      implementationMode: "pipeline",
      inputFields: [{ id: "f_n", name: "n", type: "number", required: true }],
      pipelineSteps: [
        {
          id: "step_tr_tool_calc_square",
          type: "transform",
          label: "squareNumber",
          name: "squareNumber",
          enabled: true,
          outputVariable: "squareResult",
          transformerNodeId: "transformer-f5b348da-2cb5-47ee-8f00-d171bd7a7129",
          functionRef: {
            name: "squareNumber",
            importPath: "@workspace/transformers",
            isGlobal: true,
          },
          inputBindings: [
            {
              argName: "n",
              source: { kind: "req_body", field: "n" },
            },
          ],
        },
      ],
      returnBinding: {
        argName: "returnValue",
        source: { kind: "step_output", stepId: "step_tr_tool_calc_square" },
      },
      returnType: "object",
      ...overrides,
    },
  };
}

describe("executeConnectedToolCall pipeline & transformer return mapping", () => {
  it("executes a transform step and returns the transformer output instead of { success: true }", async () => {
    const toolNode = makeSquareToolNode();
    const transformerNode = makeSquareTransformerNode();
    const toolDefs = buildLLMToolDefinitions([
      { id: toolNode.id, name: "square_finder", source: "inline", node: toolNode },
    ]);

    const record = await executeConnectedToolCall({
      toolCall: { id: "call_1", name: "square_finder", arguments: JSON.stringify({ n: 16 }) },
      toolDefs,
      state: {},
      cloneFn: clone,
      nodes: [toolNode, transformerNode],
      edges: [],
    });

    expect(record.status).toBe("success");
    expect(record.result).toEqual({ result: 256 });
  });

  it("extracts a nested field when returnBinding specifies field (e.g. result)", async () => {
    const toolNode = makeSquareToolNode({
      returnBinding: {
        argName: "returnValue",
        source: {
          kind: "step_output",
          stepId: "step_tr_tool_calc_square",
          field: "result",
        },
      },
    });
    const transformerNode = makeSquareTransformerNode();
    const toolDefs = buildLLMToolDefinitions([
      { id: toolNode.id, name: "square_finder", source: "inline", node: toolNode },
    ]);

    const record = await executeConnectedToolCall({
      toolCall: { id: "call_2", name: "square_finder", arguments: JSON.stringify({ n: 16 }) },
      toolDefs,
      state: {},
      cloneFn: clone,
      nodes: [toolNode, transformerNode],
      edges: [],
    });

    expect(record.status).toBe("success");
    expect(record.result).toBe(256);
  });

  it("prefers pipelineSteps over stale functionBody when implementationMode is pipeline", async () => {
    const toolNode = makeSquareToolNode({
      functionBody: "return { result: 999 };",
    });
    const transformerNode = makeSquareTransformerNode();
    const toolDefs = buildLLMToolDefinitions([
      { id: toolNode.id, name: "square_finder", source: "inline", node: toolNode },
    ]);

    const record = await executeConnectedToolCall({
      toolCall: { id: "call_3", name: "square_finder", arguments: JSON.stringify({ n: 5 }) },
      toolDefs,
      state: {},
      cloneFn: clone,
      nodes: [toolNode, transformerNode],
      edges: [],
    });

    expect(record.status).toBe("success");
    expect(record.result).toEqual({ result: 25 });
  });

  it("returns an error instead of { success: true } when the referenced transformer node is missing", async () => {
    const toolNode = makeSquareToolNode();
    const toolDefs = buildLLMToolDefinitions([
      { id: toolNode.id, name: "square_finder", source: "inline", node: toolNode },
    ]);

    const record = await executeConnectedToolCall({
      toolCall: { id: "call_4", name: "square_finder", arguments: JSON.stringify({ n: 16 }) },
      toolDefs,
      state: {},
      cloneFn: clone,
      nodes: [toolNode],
      edges: [],
    });

    expect(record.status).toBe("error");
    expect(record.error).toContain("squareNumber");
  });

  it("mergeGlobalTransformerNodes appends global transformers without duplicating existing studio nodes", () => {
    const toolNode = makeSquareToolNode();
    const globalTransformer = makeSquareTransformerNode();
    const merged = mergeGlobalTransformerNodes(
      [toolNode],
      [
        globalTransformer as unknown as Parameters<typeof mergeGlobalTransformerNodes>[1][number],
        { id: "service_1", type: "service", position: { x: 0, y: 0 }, data: {} } as unknown as Parameters<
          typeof mergeGlobalTransformerNodes
        >[1][number],
      ],
    );

    expect(merged.map((n) => n.id)).toEqual([
      "tool_calc_square",
      "transformer-f5b348da-2cb5-47ee-8f00-d171bd7a7129",
    ]);
  });
});
