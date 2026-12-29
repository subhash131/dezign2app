import { describe, it, expect } from "vitest";
import { resolveTypeMismatchConfigItem } from "../mismatchNavigation";

describe("resolveTypeMismatchConfigItem", () => {
  it("maps page-level hook mismatch to webPage config with selectedHookId", () => {
    expect(
      resolveTypeMismatchConfigItem("page-1", {
        sectionId: "",
        sectionName: "Page Hooks",
        kind: "hook",
        itemId: "h-name",
        itemName: "name",
        message: 'Page hook "name" initial value mismatch',
      }),
    ).toEqual({
      type: "webPage",
      id: "page-1",
      nodeId: "page-1",
      selectedHookId: "h-name",
    });
  });

  it("maps section-level hook mismatch to pageSection hooks tab with selectedHookId", () => {
    expect(
      resolveTypeMismatchConfigItem("page-1", {
        sectionId: "sec-1",
        sectionName: "Main Content",
        kind: "hook",
        itemId: "sh-1",
        itemName: "email",
        message: 'Hook "email" initial value mismatch',
      }),
    ).toEqual({
      type: "pageSection",
      id: "sec-1",
      nodeId: "page-1",
      initialTab: "hooks",
      selectedHookId: "sh-1",
    });
  });

  it("maps action, state, and component mismatches to their direct config or section tab fallback", () => {
    expect(
      resolveTypeMismatchConfigItem("page-1", {
        sectionId: "sec-1",
        sectionName: "Main Content",
        kind: "action",
        itemId: "act-1",
        message: "Action mismatch",
      }),
    ).toEqual({
      type: "pageEvent",
      id: "act-1",
      nodeId: "page-1",
      sectionId: "sec-1",
    });

    expect(
      resolveTypeMismatchConfigItem("page-1", {
        sectionId: "sec-1",
        sectionName: "Main Content",
        kind: "action",
        message: "Action fallback",
      }),
    ).toEqual({
      type: "pageSection",
      id: "sec-1",
      nodeId: "page-1",
      initialTab: "actions",
    });

    expect(
      resolveTypeMismatchConfigItem("page-1", {
        sectionId: "sec-1",
        sectionName: "Main Content",
        kind: "state",
        itemId: "st-1",
        message: "State mismatch",
      }),
    ).toEqual({
      type: "pageState",
      id: "st-1",
      nodeId: "page-1",
      sectionId: "sec-1",
    });

    expect(
      resolveTypeMismatchConfigItem("page-1", {
        sectionId: "sec-1",
        sectionName: "Main Content",
        kind: "component",
        itemId: "comp-1",
        message: "Component mismatch",
      }),
    ).toEqual({
      type: "sectionComponent",
      id: "comp-1",
      nodeId: "page-1",
      sectionId: "sec-1",
    });
  });
});
