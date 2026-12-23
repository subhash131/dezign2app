import type { BaseMessage } from "@langchain/core/messages";
import { getMessageToolCalls } from "./utils";

export interface PrecedingAssistantContext {
  latestUserText: string;
  assistantMessageText: string;
  initiatingUserText: string;
}

const CARD_OR_FAILURE_MARKER_RE =
  /<!--\s*(?:MINI_DESIGN_CARD|DISCOVERY_CARD|STAGE_APPROVAL_CARD)\s*-->|^Verification found unresolved gaps/im;

function extractRawMessageText(msg: BaseMessage | undefined): string {
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const textVal = (part as { text?: unknown }).text;
          return typeof textVal === "string" ? textVal : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("");
  }
  return JSON.stringify(msg.content ?? "");
}

function stripAssistantTraceNoise(raw: string): string {
  return raw
    .replace(/<!--\s*(?:AGENT_TRACE:[\s\S]*?|PLAN_STEPS:[\s\S]*?)\s*-->/g, "")
    .split("\n")
    .filter(
      (line) =>
        !/^\s*\*?(?:🔧\s*Tool used:|⏳\s*Tool running:|❌\s*Tool failed:)/i.test(
          line,
        ),
    )
    .join("\n")
    .trim();
}

/**
 * Purely structural extractor (no keyword/regex guessing): returns the latest
 * user message, the immediately preceding non-card assistant message, and the
 * user message that initiated that assistant turn.
 */
export function extractPrecedingAssistantContext(
  messages: readonly BaseMessage[],
): PrecedingAssistantContext | null {
  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx <= 0) return null;

  const latestUserText = extractRawMessageText(messages[latestHumanIdx]).trim();
  if (!latestUserText) return null;

  let prevAiIdx = -1;
  for (let i = latestHumanIdx - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "human") break;
    if (msg.type === "ai" && getMessageToolCalls(msg).length === 0) {
      const candidate = extractRawMessageText(msg).trim();
      if (candidate) {
        prevAiIdx = i;
        break;
      }
    }
  }
  if (prevAiIdx === -1) return null;

  const rawAssistant = extractRawMessageText(messages[prevAiIdx]);
  if (CARD_OR_FAILURE_MARKER_RE.test(rawAssistant)) {
    return null;
  }
  const assistantMessageText = stripAssistantTraceNoise(rawAssistant);
  if (!assistantMessageText) return null;

  let initiatingUserText = "";
  for (let i = prevAiIdx - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      initiatingUserText = extractRawMessageText(messages[i]).trim();
      break;
    }
  }

  return {
    latestUserText,
    assistantMessageText,
    initiatingUserText,
  };
}

/**
 * Formats a self-contained canvas edit instruction when intent matching
 * determines the user is confirming an assistant proposal.
 */
export function buildConfirmedProposalInstruction(params: {
  ctx: PrecedingAssistantContext | null;
  resolvedInstruction?: string;
  latestUserText?: string;
}): string {
  const { ctx, resolvedInstruction, latestUserText } = params;
  const trimmedResolved = resolvedInstruction?.trim();
  if (!ctx) {
    return trimmedResolved || latestUserText?.trim() || "";
  }
  const parts = [
    `Implement the proposed design/changes that the user just confirmed ("${ctx.latestUserText}").`,
  ];
  if (ctx.initiatingUserText) {
    parts.push(`Original user request: "${ctx.initiatingUserText}"`);
  }
  if (trimmedResolved) {
    parts.push(`Intent summary: ${trimmedResolved}`);
  }
  parts.push(`Confirmed Assistant Proposal:\n${ctx.assistantMessageText}`);
  return parts.join("\n\n");
}
