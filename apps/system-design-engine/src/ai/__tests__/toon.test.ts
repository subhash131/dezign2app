import { describe, expect, it } from "vitest";
import { encodeToon } from "../toon";
import { formatCanvasState } from "../utils";

describe("encodeToon", () => {
  it("encodes uniform object arrays in tabular format", () => {
    const out = encodeToon({
      users: [
        { id: 1, name: "Alice", active: true },
        { id: 2, name: "Bob, Jr.", active: false },
      ],
    });
    expect(out).toBe(
      [
        "users[2]{id,name,active}:",
        "  1,Alice,true",
        '  2,"Bob, Jr.",false',
      ].join("\n"),
    );
  });

  it("quotes strings that look like numbers, booleans, or contain special chars", () => {
    const out = encodeToon({
      empty: "",
      boolLike: "true",
      numLike: "42",
      leadingSpace: " hi",
      dash: "-item",
      colon: "a:b",
      normal: "hello_world",
    });
    expect(out).toBe(
      [
        'empty: ""',
        'boolLike: "true"',
        'numLike: "42"',
        'leadingSpace: " hi"',
        'dash: "-item"',
        'colon: "a:b"',
        "normal: hello_world",
      ].join("\n"),
    );
  });
});

describe("formatCanvasState TOON snapshot", () => {
  it("includes lossless TOON data with all domain fields while stripping transient ReactFlow UI flags", () => {
    const formatted = formatCanvasState({
      nodes: [
        {
          id: "svc_1",
          nodeId: "svc_1",
          type: "service",
          position: { x: 10, y: 20 },
          selected: true,
          dragging: false,
          measured: { width: 200, height: 100 },
          data: {
            label: "Orders API",
            customFlag: "preserve_me",
          },
        } as unknown as NonNullable<
          NonNullable<Parameters<typeof formatCanvasState>[0]>["nodes"]
        >[number],
      ],
      edges: [],
      endpoints: [
        {
          id: "ep_1",
          nodeId: "svc_1",
          type: "POST",
          name: "/orders",
          pipelineSteps: [
            {
              id: "step_1",
              type: "transform",
              name: "NormalizeOrder",
              enabled: true,
              customStepMeta: "keep_every_field",
            },
          ],
        },
      ],
    });

    expect(formatted).toContain("### EXISTING CANVAS NODES (1)");
    expect(formatted).toContain("### FULL CANVAS DATA (TOON)");
    expect(formatted).toContain("```toon");
    expect(formatted).toContain("customFlag: preserve_me");
    expect(formatted).toContain(
      "pipelineSteps[1]{id,type,name,enabled,customStepMeta}:",
    );
    expect(formatted).toContain(
      "step_1,transform,NormalizeOrder,true,keep_every_field",
    );
    expect(formatted).not.toContain("selected:");
    expect(formatted).not.toContain("dragging:");
    expect(formatted).not.toContain("measured:");
  });
});
