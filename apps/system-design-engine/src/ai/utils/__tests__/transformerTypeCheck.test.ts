import { describe, it, expect } from "vitest";
import {
  checkTransformersWithTsc,
  checkNodeReducersAndHooksWithTsc,
} from "../transformerTypeCheck";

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

describe("checkNodeReducersAndHooksWithTsc", () => {
  it("passes state_store string reducer using next.payload without failing on canonical actions list", async () => {
    const nodes = [
      {
        nodeId: "store_1",
        type: "state_store",
        data: {
          fields: [
            {
              id: "f_display",
              name: "display",
              type: "string",
              actions: ["set", "append", "prepend", "reset"],
              customReducerCode: `(prev, next) => {
  const current = typeof prev === "string" ? prev : "";
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const rawValue =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  const incoming = rawValue !== undefined && rawValue !== null ? String(rawValue) : "";
  if (action === "replace" || action === "set") return incoming;
  if (action === "append" || action === "concat") return current + incoming;
  if (action === "reset" || action === "clear") return "";
  return current;
}`,
            },
          ],
        },
      },
    ];

    const diagnostics = await checkNodeReducersAndHooksWithTsc(nodes);
    expect(diagnostics["store_1"]).toBeUndefined();
  });

  it("reports TS2367 when explicit reducerActions omits an action branch checked in code", async () => {
    const nodes = [
      {
        nodeId: "store_restricted",
        type: "state_store",
        data: {
          fields: [
            {
              id: "f_display",
              name: "display",
              type: "string",
              reducerActions: ["set", "reset"],
              customReducerCode: `(prev, next) => {
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;
  if (action === "replace") return "";
  if (action === "reset") return "";
  return typeof prev === "string" ? prev : "";
}`,
            },
          ],
        },
      },
    ];

    const diagnostics = await checkNodeReducersAndHooksWithTsc(nodes);
    expect(diagnostics["store_restricted"]).toBeDefined();
    expect(diagnostics["store_restricted"]!.some((d) => d.code === 2367)).toBe(true);
  });
});
