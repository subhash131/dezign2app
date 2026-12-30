import { describe, it, expect } from "vitest";
import type { BackendNode } from "@workspace/canvas";
import { buildToolReturnSources } from "../toolStepTypes";

describe("buildToolReturnSources", () => {
  it("resolves transformer returnSchema fields (e.g. result: number) without emitting blank paths", () => {
    const allNodes: BackendNode[] = [
      {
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
      } as unknown as BackendNode,
    ];

    const sources = buildToolReturnSources(
      [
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
          inputBindings: [],
        },
      ],
      [{ id: "f_n", name: "n", type: "number", required: true }],
      undefined,
      [],
      allNodes,
    );

    const stepSource = sources.find((s) => s.id === "step:step_tr_tool_calc_square");
    expect(stepSource).toBeDefined();
    expect(stepSource?.paths).toEqual([
      {
        path: "result",
        type: "number",
        description: undefined,
      },
    ]);
    expect(stepSource?.paths.some((p) => p.path === "")).toBe(false);
  });
});
