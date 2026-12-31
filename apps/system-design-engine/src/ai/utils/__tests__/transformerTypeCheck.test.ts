import { describe, it, expect } from "vitest";
import { checkTransformersWithTsc } from "../transformerTypeCheck";

describe("checkTransformersWithTsc", () => {
  it("detects TS2345 (noUncheckedIndexedAccess) on array indexing inside transformer code", async () => {
    const nodes = [
      {
        nodeId: "tr_calc",
        type: "transformer",
        data: {
          functionName: "applyCalculatorButton",
          logicMode: "code",
          inputSchema: [
            { name: "currentDisplay", type: "string", required: true },
            { name: "button", type: "string", required: true },
          ],
          returnSchema: [
            { name: "nextDisplay", type: "string", required: true },
            { name: "pressedButton", type: "string", required: true },
          ],
          code: [
            "const tokens = currentDisplay.split(' ');",
            "const i = 1;",
            "if (['+', '-', '*', '/'].includes(tokens[i - 1])) {",
            "  return { nextDisplay: '0', pressedButton: button };",
            "}",
            "return { nextDisplay: currentDisplay, pressedButton: button };",
          ].join("\n"),
        },
      },
    ];

    const diagnostics = await checkTransformersWithTsc(nodes, nodes, []);
    const calcErrors = diagnostics["tr_calc"];
    expect(calcErrors).toBeDefined();
    expect(calcErrors!.length).toBeGreaterThan(0);
    expect(calcErrors!.some((d) => d.code === 2345)).toBe(true);
  });

  it("passes valid transformer code with packageImports ambient declarations", async () => {
    const nodes = [
      {
        nodeId: "tr_valid",
        type: "transformer",
        data: {
          functionName: "tagPayload",
          logicMode: "code",
          inputSchema: [{ name: "label", type: "string", required: true }],
          returnSchema: [
            { name: "id", type: "string", required: true },
            { name: "label", type: "string", required: true },
          ],
          packageImports: [{ packageName: "uuid", namedImports: ["v4"] }],
          code: [
            "const id = String(v4());",
            "return { id, label };",
          ].join("\n"),
        },
      },
    ];

    const diagnostics = await checkTransformersWithTsc(nodes, nodes, []);
    expect(diagnostics["tr_valid"]).toBeUndefined();
  });
});
