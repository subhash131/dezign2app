import { describe, expect, it } from "vitest";
import { formatCanvasNodeMentions } from "../aiMessageUtils";

describe("formatCanvasNodeMentions", () => {
  const nodes = [
    {
      id: "auth-ec368948-b105-4075-b729-a71f9ca0d73c",
      type: "auth",
      data: { label: "BetterAuth v1.6" },
    },
    {
      id: "webapp-62949b04-c483-48eb-b822-5af53ab66a77",
      type: "webApp",
      data: { label: "ChatApp" },
    },
    {
      id: "entity-11111111-2222-3333-4444-555555555555",
      type: "entity",
      data: { tableName: "users" },
    },
  ];

  it("converts parenthesized known node IDs into clickable node: links without showing the raw ID", () => {
    const input =
      "- **BetterAuth v1.6** (auth-ec368948-b105-4075-b729-a71f9ca0d73c)\n- ChatApp (webapp-62949b04-c483-48eb-b822-5af53ab66a77)";
    const output = formatCanvasNodeMentions(input, nodes);
    expect(output).toBe(
      "- [BetterAuth v1.6](node:auth-ec368948-b105-4075-b729-a71f9ca0d73c)\n- [ChatApp](node:webapp-62949b04-c483-48eb-b822-5af53ab66a77)",
    );
  });

  it("converts bare or backticked known node IDs into clickable links using the node label", () => {
    const input = "Check `entity-11111111-2222-3333-4444-555555555555` table.";
    expect(formatCanvasNodeMentions(input, nodes)).toBe(
      "Check [users](node:entity-11111111-2222-3333-4444-555555555555) table.",
    );
  });

  it("strips unknown UUID node IDs in parentheses and preserves existing node: links", () => {
    const input =
      "See [ChatApp](node:webapp-62949b04-c483-48eb-b822-5af53ab66a77) and Legacy Service (service-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee).";
    expect(formatCanvasNodeMentions(input, nodes)).toBe(
      "See [ChatApp](node:webapp-62949b04-c483-48eb-b822-5af53ab66a77) and Legacy Service.",
    );
  });
});
