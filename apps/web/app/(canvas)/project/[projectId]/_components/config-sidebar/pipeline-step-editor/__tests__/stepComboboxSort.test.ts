import { describe, it, expect } from "vitest";
import { sortStepComboboxOptions } from "../StepCombobox";

describe("sortStepComboboxOptions", () => {
  const options = [
    { value: "tool_input", label: "Tool Input (input)", group: "Tool Context" },
    { value: "state", label: "Graph State (state)", group: "Graph State" },
    { value: "env", label: "Environment (.env)", group: "Environment" },
    { value: "inline", label: "Inline (${...})", group: "Other" },
  ];

  it("keeps all items visible and sorts best matches first when typing a query", () => {
    const sorted = sortStepComboboxOptions(options, "state");
    expect(sorted).toHaveLength(options.length);
    expect(sorted[0]?.value).toBe("state");
    expect(sorted.map((o) => o.value)).toEqual([
      "state",
      "tool_input",
      "env",
      "inline",
    ]);
  });

  it("preserves original order without hiding items when query matches selected label", () => {
    const sorted = sortStepComboboxOptions(
      options,
      "Tool Input (input)",
      "Tool Input (input)",
    );
    expect(sorted.map((o) => o.value)).toEqual([
      "tool_input",
      "state",
      "env",
      "inline",
    ]);
  });
});
