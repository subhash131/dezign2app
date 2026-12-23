import { describe, expect, it } from "vitest";
import type { StudioFrameNode } from "@workspace/canvas";
import {
  auditStudioTreeInvariants,
  formatStudioToolSummary,
  inferStudioPlanFromHistory,
} from "../ui-agent/studioDesignAgent";

function makeRoot(children: StudioFrameNode["children"] = []): StudioFrameNode {
  return {
    id: "root-page-1",
    nodeType: "frame",
    name: "Root",
    frameLayout: {
      display: "stack-v",
      gap: 12,
      padding: { top: 16, right: 16, bottom: 16, left: 16 },
      alignItems: "stretch",
      justifyContent: "start",
      wrap: false,
    },
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "hug",
    },
    children,
  };
}

describe("studioDesignAgent helpers", () => {
  it("infers proposed design card from chat history", () => {
    const inferred = inferStudioPlanFromHistory([
      { role: "user", content: "Redesign the signup page" },
      {
        role: "assistant",
        content:
          "<!-- MINI_DESIGN_CARD -->\n### Design: Signup Flow\n\n#### 4. Feature Implementation Roadmap\n- [ ] **Feature 1: Layout shell** — Split hero and form\n\nReply **approve** to implement this design (1 slice at a time), or tell me what to adjust.",
      },
    ]);

    expect(inferred.planStatus).toBe("proposed");
    expect(inferred.planContent).toContain("### Design: Signup Flow");
    expect(inferred.prevAiWasClarification).toBe(false);
  });

  it("infers approved roadmap with unchecked slices", () => {
    const plan =
      "#### 4. Feature Implementation Roadmap\n- [x] **Feature 1: Hero**\n- [ ] **Feature 2: Auth form**";
    const inferred = inferStudioPlanFromHistory([
      { role: "user", content: "approve" },
      {
        role: "assistant",
        content:
          "<!-- STUDIO_ROADMAP_APPROVED -->\nCompleted Feature 1. Reply **continue**.",
        plan,
      },
    ]);

    expect(inferred.planStatus).toBe("approved");
    expect(inferred.planContent).toBe(plan);
  });

  it("infers completed roadmap when all slices are checked", () => {
    const plan =
      "#### 4. Feature Implementation Roadmap\n- [x] **Feature 1: Hero**\n- [x] **Feature 2: Auth form**";
    const inferred = inferStudioPlanFromHistory([
      {
        role: "assistant",
        content: "<!-- STUDIO_ROADMAP_APPROVED -->\nAll roadmap slices complete.",
        plan,
      },
    ]);

    expect(inferred.planStatus).toBe("completed");
  });

  it("detects clarification turn from previous assistant message", () => {
    const inferred = inferStudioPlanFromHistory([
      { role: "user", content: "make the signup page look modern" },
      {
        role: "assistant",
        content:
          'Before drafting the Studio design & roadmap, please clarify these details (or reply **"use defaults"**):\n\n1. Should it use a split layout or centered card?',
      },
    ]);

    expect(inferred.prevAiWasClarification).toBe(true);
    expect(inferred.planStatus).toBe("none");
  });

  it("audits layout children-slot invariant", () => {
    const emptyRoot = makeRoot();
    expect(auditStudioTreeInvariants(emptyRoot, false)).toEqual([]);
    const warnings = auditStudioTreeInvariants(emptyRoot, true);
    expect(warnings.length).toBe(1);
    expect(warnings[0]).toContain("children-slot");

    const validLayoutRoot = makeRoot([
      {
        id: "slot-1",
        nodeType: "children-slot",
        name: "Children",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      },
    ]);
    expect(auditStudioTreeInvariants(validLayoutRoot, true)).toEqual([]);
  });

  it("formats studio tool summaries cleanly", () => {
    expect(
      formatStudioToolSummary("mutate_studio_node", {
        operation: "reorder",
        parentFrameId: "main-content",
      }),
    ).toBe("Reorder main-content");
    expect(formatStudioToolSummary("upsert_studio_tree")).toBe(
      "Updating Studio layout tree",
    );
  });
});
