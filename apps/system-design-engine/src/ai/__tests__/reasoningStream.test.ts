import { describe, expect, it } from "vitest";
import {
  extractChunkReasoningAndText,
  stripInlineThinkTags,
  ThinkTagStreamSplitter,
} from "../reasoningStream";

describe("reasoningStream", () => {
  it("extracts reasoning_content, reasoning, and thinking content blocks", () => {
    expect(
      extractChunkReasoningAndText({
        content: "Answer",
        additional_kwargs: { reasoning_content: "Step 1" },
      }),
    ).toEqual({ reasoning: "Step 1", rawText: "Answer" });

    expect(
      extractChunkReasoningAndText({
        content: "",
        additional_kwargs: { reasoning: "Ollama thought" },
      }),
    ).toEqual({ reasoning: "Ollama thought", rawText: "" });

    expect(
      extractChunkReasoningAndText({
        content: [
          { type: "thinking", thinking: "Internal check" },
          { type: "text", text: "Final output" },
        ],
      }),
    ).toEqual({ reasoning: "Internal check", rawText: "Final output" });
  });

  it("splits <think>...</think> even when tags span multiple stream chunks", () => {
    const splitter = new ThinkTagStreamSplitter();
    const parts = [
      "<thi",
      "nk>Check schema",
      " first.</th",
      "ink>Hello ",
      "world!",
    ];

    let allReasoning = "";
    let allText = "";
    for (const part of parts) {
      const out = splitter.push(part);
      allReasoning += out.reasoning;
      allText += out.text;
    }
    const tail = splitter.flush();
    allReasoning += tail.reasoning;
    allText += tail.text;

    expect(allReasoning).toBe("Check schema first.");
    expect(allText).toBe("Hello world!");
  });

  it("strips inline <think> blocks from fallback text", () => {
    expect(
      stripInlineThinkTags("<think>hidden plan</think>\nVisible reply"),
    ).toBe("Visible reply");
  });
});
