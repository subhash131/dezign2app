const OPEN_TAG = "<think>";
const CLOSE_TAG = "</think>";

function longestTagPrefixSuffix(text: string, tag: string): number {
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len >= 1; len--) {
    if (text.endsWith(tag.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

/**
 * Stateful streaming splitter for models that inline `<think>...</think>` inside content strings.
 */
export class ThinkTagStreamSplitter {
  private inThink = false;
  private pending = "";

  push(chunk: string): { reasoning: string; text: string } {
    if (!chunk) return { reasoning: "", text: "" };

    let buf = this.pending + chunk;
    this.pending = "";
    let reasoning = "";
    let text = "";

    while (buf.length > 0) {
      if (!this.inThink) {
        const openIdx = buf.indexOf(OPEN_TAG);
        if (openIdx !== -1) {
          text += buf.slice(0, openIdx);
          buf = buf.slice(openIdx + OPEN_TAG.length);
          this.inThink = true;
          continue;
        }
        const hold = longestTagPrefixSuffix(buf, OPEN_TAG);
        text += buf.slice(0, buf.length - hold);
        this.pending = buf.slice(buf.length - hold);
        break;
      } else {
        const closeIdx = buf.indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          reasoning += buf.slice(0, closeIdx);
          buf = buf.slice(closeIdx + CLOSE_TAG.length);
          this.inThink = false;
          continue;
        }
        const hold = longestTagPrefixSuffix(buf, CLOSE_TAG);
        reasoning += buf.slice(0, buf.length - hold);
        this.pending = buf.slice(buf.length - hold);
        break;
      }
    }

    return { reasoning, text };
  }

  flush(): { reasoning: string; text: string } {
    const rest = this.pending;
    this.pending = "";
    if (!rest) return { reasoning: "", text: "" };
    return this.inThink
      ? { reasoning: rest, text: "" }
      : { reasoning: "", text: rest };
  }
}

export function stripInlineThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

/**
 * Extracts explicit reasoning and visible text pieces from a LangChain stream chunk.
 */
export function extractChunkReasoningAndText(chunk: unknown): {
  reasoning: string;
  rawText: string;
} {
  if (!chunk || typeof chunk !== "object") {
    return { reasoning: "", rawText: "" };
  }

  const c = chunk as {
    content?: unknown;
    additional_kwargs?: Record<string, unknown>;
  };

  let reasoning = "";
  let rawText = "";

  const kwargs = c.additional_kwargs;
  if (kwargs) {
    if (typeof kwargs.reasoning_content === "string") {
      reasoning += kwargs.reasoning_content;
    } else if (typeof kwargs.reasoning === "string") {
      reasoning += kwargs.reasoning;
    }
  }

  if (typeof c.content === "string") {
    rawText += c.content;
  } else if (Array.isArray(c.content)) {
    for (const part of c.content) {
      if (!part || typeof part !== "object") continue;
      const block = part as Record<string, unknown>;
      if (block.type === "thinking") {
        if (typeof block.thinking === "string") {
          reasoning += block.thinking;
        } else if (typeof block.text === "string") {
          reasoning += block.text;
        }
      } else if (block.type === "reasoning") {
        if (typeof block.reasoning === "string") {
          reasoning += block.reasoning;
        } else if (typeof block.text === "string") {
          reasoning += block.text;
        }
      } else if (block.type === "text" && typeof block.text === "string") {
        rawText += block.text;
      }
    }
  }

  return { reasoning, rawText };
}

/**
 * Extracts visible text from a completed LangChain message (handling both string
 * content and multi-block content arrays such as `[{ type: "thinking" }, { type: "text" }]`)
 * and strips inline `<think>...</think>` blocks.
 */
export function extractVisibleTextFromMessage(msg: unknown): string {
  if (typeof msg === "string") {
    return stripInlineThinkTags(msg);
  }
  if (!msg || typeof msg !== "object") {
    return "";
  }
  const obj = msg as { content?: unknown; kwargs?: { content?: unknown } };
  const content = obj.content !== undefined ? obj.content : obj.kwargs?.content;
  if (typeof content === "string") {
    return stripInlineThinkTags(content);
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const rec = part as Record<string, unknown>;
          if (rec.type === "thinking" || rec.type === "reasoning") {
            return "";
          }
          if (rec.type === "text" && typeof rec.text === "string") {
            return rec.text;
          }
          if (rec.type === undefined && typeof rec.text === "string") {
            return rec.text;
          }
        }
        return "";
      })
      .join("");
    return stripInlineThinkTags(joined);
  }
  return "";
}
