import { describe, it, expect } from "vitest";
import { Position } from "@xyflow/react";
import { buildBackEdgePath, isBackLoopEdge } from "../LangGraphFlowEdge";

describe("LangGraphFlowEdge geometry helpers", () => {
  describe("isBackLoopEdge", () => {
    it("returns false for forward left-to-right edges", () => {
      expect(isBackLoopEdge("agentNode", "verifyResult", 500, 820)).toBe(false);
    });

    it("returns false for slight horizontal overlap within threshold", () => {
      expect(isBackLoopEdge("a", "b", 520, 500)).toBe(false);
    });

    it("returns true for backward right-to-left edges", () => {
      expect(isBackLoopEdge("feedbackRouter", "agentNode", 1400, 500)).toBe(
        true,
      );
    });

    it("returns true for self-loop edges", () => {
      expect(isBackLoopEdge("agentNode", "agentNode", 500, 780)).toBe(true);
    });

    it("returns false for vertical resource-wiring edges even when sourceX > targetX", () => {
      expect(
        isBackLoopEdge(
          "tool_ref_agentNode",
          "agentNode",
          2080,
          1880,
          Position.Bottom,
          Position.Top,
        ),
      ).toBe(false);
    });
  });

  describe("buildBackEdgePath", () => {
    it("builds a rounded U-turn underside path with midpoint label at loopY", () => {
      const result = buildBackEdgePath({
        sourceX: 1400,
        sourceY: 420,
        targetX: 500,
        targetY: 400,
        loopY: 640,
      });

      expect(result.path.startsWith("M 1400 420")).toBe(true);
      expect(result.path.endsWith("L 500 400")).toBe(true);
      expect(result.path).toContain("Q 1440 420");
      expect(result.path).toContain("Q 460 640");
      expect(result.labelX).toBe(950);
      expect(result.labelY).toBe(640);
    });

    it("enforces minimum vertical clearance even if loopY is too high", () => {
      const result = buildBackEdgePath({
        sourceX: 1000,
        sourceY: 500,
        targetX: 400,
        targetY: 480,
        loopY: 490,
      });

      expect(result.labelY).toBeGreaterThanOrEqual(556);
    });

    it("handles self-loop coordinates cleanly", () => {
      const result = buildBackEdgePath({
        sourceX: 780,
        sourceY: 300,
        targetX: 500,
        targetY: 300,
        loopY: 520,
      });

      expect(result.path.startsWith("M 780 300")).toBe(true);
      expect(result.path.endsWith("L 500 300")).toBe(true);
      expect(result.labelX).toBe(640);
      expect(result.labelY).toBe(520);
    });
  });
});
