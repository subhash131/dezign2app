import { describe, it, expect } from "vitest";
import type { LangGraphCanvasNode, LangGraphCanvasEdge } from "@workspace/canvas";
import {
  formatRouterBranchEdgeLabel,
  getRouterTargetOptions,
  resolveRouterBranchTargetValue,
} from "../RouterNodeInspector";

const makeNode = (
  id: string,
  type: string,
  data: Record<string, unknown> = {},
): LangGraphCanvasNode =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    data,
  }) as unknown as LangGraphCanvasNode;

describe("RouterNodeInspector helpers", () => {
  const sampleNodes: LangGraphCanvasNode[] = [
    makeNode("START", "start", { label: "START" }),
    makeNode("agentNode", "langgraph_node", { name: "agentNode", label: "agentNode" }),
    makeNode("verifyResult", "step", { label: "verifyResult", stepType: "evaluator" }),
    makeNode("feedbackRouter", "step", { label: "feedbackRouter", stepType: "router" }),
    makeNode("agent_ref_1", "langgraph_agent_ref", { label: "↩ agentNode (Ref)" }),
    makeNode("tool_ref_1", "langgraph_tool_ref", { label: "Tool Ref" }),
    makeNode("llm_ref_1", "langgraph_llm_ref", { label: "LLM Ref" }),
    makeNode("end_node", "end", { label: "END State" }),
  ];

  describe("getRouterTargetOptions", () => {
    it("includes flow targets, excludes START/resource refs/self, and puts END last", () => {
      const options = getRouterTargetOptions(sampleNodes, "feedbackRouter");
      expect(options.map((o) => o.id)).toEqual([
        "agent_ref_1",
        "agentNode",
        "verifyResult",
        "end_node",
      ]);
      expect(options.at(-1)).toEqual({
        id: "end_node",
        label: "END",
        kind: "Terminal",
        isEnd: true,
      });
    });
  });

  describe("resolveRouterBranchTargetValue", () => {
    it("prefers connected canvas edge target over branch.targetId", () => {
      const edges = [
        {
          id: "e1",
          source: "feedbackRouter",
          sourceHandle: "branch_retry",
          target: "agentNode",
        },
      ] as unknown as LangGraphCanvasEdge[];

      expect(
        resolveRouterBranchTargetValue(
          { id: "branch_retry", targetId: "verifyResult" },
          edges,
          sampleNodes,
          "feedbackRouter",
        ),
      ).toBe("agentNode");
    });

    it("normalizes END targetId to the canvas end node id", () => {
      expect(
        resolveRouterBranchTargetValue(
          { id: "branch_approved", targetId: "END" },
          [],
          sampleNodes,
          "feedbackRouter",
        ),
      ).toBe("end_node");
    });

    it("returns empty string when neither edge nor targetId is set", () => {
      expect(
        resolveRouterBranchTargetValue(
          { id: "branch_new" },
          [],
          sampleNodes,
          "feedbackRouter",
        ),
      ).toBe("");
    });
  });

  describe("formatRouterBranchEdgeLabel", () => {
    it("uses explicit label when provided", () => {
      expect(
        formatRouterBranchEdgeLabel({
          label: "Retry Calculation",
          isDefault: false,
          field: "isValid",
          operator: "eq",
          value: "false",
        }),
      ).toBe("Retry Calculation");
    });

    it("falls back to condition expression or Default", () => {
      expect(
        formatRouterBranchEdgeLabel({
          label: "",
          isDefault: false,
          field: "isValid",
          operator: "eq",
          value: "false",
        }),
      ).toBe("state.isValid eq 'false'");

      expect(
        formatRouterBranchEdgeLabel({
          label: "",
          isDefault: true,
          field: "isValid",
          operator: "eq",
          value: "",
        }),
      ).toBe("Default");
    });
  });
});
