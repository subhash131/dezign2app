import { describe, expect, it } from "vitest";
import {
  formatEventTargetExpr,
  getDefaultEventTargetProp,
  getEventTargetPropSuggestions,
} from "../eventTargetProps";
import { getClientOnlySsrBlockers } from "../../ssrCompatibility";

describe("eventTargetProps", () => {
  it("returns DOM input properties for change/input events on currentTarget", () => {
    const props = getEventTargetPropSuggestions("change", "currentTarget").map((p) => p.value);
    expect(props).toContain("value");
    expect(props).toContain("checked");
    expect(props).toContain("files[0]");
    expect(props).toContain("validity.valid");
  });

  it("returns formData suggestions for submit events on currentTarget", () => {
    const props = getEventTargetPropSuggestions("submit", "currentTarget").map((p) => p.value);
    expect(props).toContain("formData.email");
    expect(props).toContain("id");
    expect(getDefaultEventTargetProp("submit", "currentTarget")).toBe("formData.email");
  });

  it("returns keyboard event root properties when targetRef is event", () => {
    const props = getEventTargetPropSuggestions("keydown", "event").map((p) => p.value);
    expect(props).toContain("key");
    expect(props).toContain("code");
    expect(props).toContain("metaKey");
    expect(props).toContain("nativeEvent.isComposing");
    expect(getDefaultEventTargetProp("keydown", "event")).toBe("key");
  });

  it("returns mouse event root properties for click events", () => {
    const props = getEventTargetPropSuggestions("click", "event").map((p) => p.value);
    expect(props).toContain("clientX");
    expect(props).toContain("clientY");
    expect(props).toContain("button");
  });

  it("formats expressions correctly for currentTarget, target, and event", () => {
    expect(formatEventTargetExpr("currentTarget", "dataset.id")).toBe("e.currentTarget.dataset.id");
    expect(formatEventTargetExpr("target", "value")).toBe("e.target.value");
    expect(formatEventTargetExpr("event", "key")).toBe("e.key");
  });

  it("groups suggestions with event-specific picks first", () => {
    const changeOpts = getEventTargetPropSuggestions("change", "currentTarget");
    expect(changeOpts[0]?.group).toBe("Suggested (change)");
    expect(changeOpts.some((o) => o.group === "Element & DOM")).toBe(true);

    const keyOpts = getEventTargetPropSuggestions("keydown", "event");
    expect(keyOpts[0]?.group).toBe("Suggested (keydown)");
    expect(keyOpts.some((o) => o.group === "Event Meta")).toBe(true);
  });

  it("marks event_target as a client-only SSR blocker", () => {
    const blockers = getClientOnlySsrBlockers([
      {
        id: "step-1",
        order: 1,
        type: "api_call",
        requestBindings: [
          {
            id: "b-1",
            slot: "query_param",
            targetField: "q",
            source: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
          },
        ],
      },
    ]);
    expect(blockers.length).toBeGreaterThan(0);
    expect(blockers[0]?.reason).toContain("DOM event target");
  });
});
